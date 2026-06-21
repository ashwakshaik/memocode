"""Memocode - Persistent AI Software Engineer Backend."""
import os
import re
import json
import uuid
import hashlib
import logging
import asyncio
from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Literal, AsyncGenerator

import jwt
import bcrypt
import numpy as np
from dotenv import load_dotenv
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Query, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import StreamingResponse
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr, ConfigDict

from emergentintegrations.llm.chat import LlmChat, UserMessage, TextDelta, StreamDone

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
EMERGENT_LLM_KEY = os.environ["EMERGENT_LLM_KEY"]
JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGO = os.environ.get("JWT_ALGORITHM", "HS256")
JWT_EXPIRE_HOURS = int(os.environ.get("JWT_EXPIRE_HOURS", "168"))

GEMINI_MODEL = "gemini-3.1-pro-preview"

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

logging.basicConfig(level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s")
logger = logging.getLogger("memocoder")

app = FastAPI(title="Memocode")
api = APIRouter(prefix="/api")
security = HTTPBearer()

CATEGORIES = ("architecture", "bug_fix", "feature", "documentation")
CategoryT = Literal["architecture", "bug_fix", "feature", "documentation"]


# -------------------- Models --------------------
class UserPublic(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    email: str
    name: str
    created_at: str


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    name: str = Field(min_length=1, max_length=80)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class TokenOut(BaseModel):
    token: str
    user: UserPublic


class Memory(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    user_id: str
    category: CategoryT
    key: str
    value: str
    source: str = "user"  # "user" | "ai_extracted"
    created_at: str


class MemoryCreate(BaseModel):
    category: CategoryT
    key: str = Field(min_length=1, max_length=120)
    value: str = Field(min_length=1, max_length=2000)


class MemoryUpdate(BaseModel):
    category: Optional[CategoryT] = None
    key: Optional[str] = None
    value: Optional[str] = None


class ChatIn(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    session_id: Optional[str] = None


class ChatMessage(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str
    user_id: str
    session_id: str
    role: Literal["user", "assistant"]
    content: str
    used_memory_ids: List[str] = []
    saved_memory_ids: List[str] = []
    created_at: str


class ChatOut(BaseModel):
    session_id: str
    user_message: ChatMessage
    assistant_message: ChatMessage
    used_memories: List[Memory]
    saved_memories: List[Memory]


class SessionInfo(BaseModel):
    id: str
    title: str
    pinned: bool = False
    created_at: str
    updated_at: str


class SessionPatch(BaseModel):
    title: Optional[str] = Field(default=None, max_length=120)
    pinned: Optional[bool] = None


# -------------------- Auth helpers --------------------
def hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def verify_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except Exception:
        return False


def make_token(user_id: str) -> str:
    payload = {
        "sub": user_id,
        "iat": datetime.now(timezone.utc),
        "exp": datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRE_HOURS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)


STREAM_TOKEN_TTL_SECONDS = 60


def make_stream_token(user_id: str) -> str:
    """Short-lived (60s) audience-scoped token for the SSE stream endpoint,
    so the long-lived bearer JWT never lands in URLs or proxy access logs."""
    payload = {
        "sub": user_id,
        "aud": "stream",
        "iat": datetime.now(timezone.utc),
        "exp": datetime.now(timezone.utc) + timedelta(seconds=STREAM_TOKEN_TTL_SECONDS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)


def decode_stream_token(token: str) -> str:
    payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO], audience="stream")
    return payload["sub"]


async def get_current_user(creds: HTTPAuthorizationCredentials = Depends(security)) -> dict:
    try:
        payload = jwt.decode(creds.credentials, JWT_SECRET, algorithms=[JWT_ALGO])
        user_id = payload.get("sub")
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid token")
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


# -------------------- Memory retrieval (hashed char-ngram embeddings) --------------------
EMBED_DIM = 2048
_NGRAM_RE = re.compile(r"\s+")


def _embed(text: str) -> List[float]:
    """Tiny self-contained 'embedding': hashed char 3-5 grams + word unigrams,
    L2-normalised. Deterministic, no external deps, good enough for short
    project-memory snippets. Returns a list of floats (BSON-safe).
    """
    if not text:
        return [0.0] * EMBED_DIM
    s = " " + _NGRAM_RE.sub(" ", text.lower().strip()) + " "
    vec = np.zeros(EMBED_DIM, dtype=np.float32)
    # char n-grams
    for n in (3, 4, 5):
        for i in range(len(s) - n + 1):
            tok = s[i:i + n]
            h = int.from_bytes(hashlib.md5(tok.encode()).digest()[:4], "big")
            sign = 1.0 if (h & 1) else -1.0
            vec[h % EMBED_DIM] += sign
    # word tokens (boosted)
    for w in re.findall(r"[a-z0-9]+", s):
        if len(w) >= 2:
            h = int.from_bytes(hashlib.md5(("w:" + w).encode()).digest()[:4], "big")
            sign = 1.0 if (h & 1) else -1.0
            vec[h % EMBED_DIM] += sign * 2.0
    norm = float(np.linalg.norm(vec))
    if norm > 0:
        vec /= norm
    return vec.tolist()


def _memory_text(doc: dict) -> str:
    return f"{doc.get('category','')} {doc.get('key','')} {doc.get('value','')}"


async def retrieve_relevant_memories(user_id: str, query: str, limit: int = 8) -> List[dict]:
    """Vector-similarity retrieval.

    SCALE NOTE: When deploying on MongoDB Atlas, swap this in-memory cosine
    scoring for a `$vectorSearch` aggregation over the `embedding` field, e.g.:

        await db.memories.aggregate([
            {"$vectorSearch": {
                "index": "memory_emb_idx", "path": "embedding",
                "queryVector": q_vec, "numCandidates": 200, "limit": limit,
                "filter": {"user_id": user_id},
            }},
        ]).to_list(limit)

    The current implementation uses the same `embedding` field layout so the
    swap is a drop-in API change once Atlas is provisioned.
    """
    docs = await db.memories.find({"user_id": user_id}, {"_id": 0}).to_list(500)
    if not docs:
        return []
    q_vec = np.asarray(_embed(query), dtype=np.float32)
    # Batched cosine — embeddings already L2-normalised so dot product == cosine.
    embs = np.empty((len(docs), EMBED_DIM), dtype=np.float32)
    for i, d in enumerate(docs):
        e = d.get("embedding")
        embs[i] = np.asarray(e if e else _embed(_memory_text(d)), dtype=np.float32)
    sims = embs @ q_vec  # shape (N,)
    order = np.argsort(-sims)
    selected = [docs[int(i)] for i in order if float(sims[int(i)]) > 0.05][:limit]
    if not selected:
        selected = [docs[int(i)] for i in order[:limit]]
    return selected


# -------------------- Gemini calls --------------------
def _make_chat(session_id: str, system_message: str) -> LlmChat:
    return LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=session_id,
        system_message=system_message,
    ).with_model("gemini", GEMINI_MODEL)


async def extract_memories_from_message(user_text: str) -> List[dict]:
    """Ask Gemini to extract any architecture decisions, bug fixes, feature requests, or docs."""
    sys = (
        "You are a memory extractor for a software project. Given a user's message, "
        "extract concrete, persistent project facts ONLY if explicitly stated. "
        "Return STRICT JSON: an array of objects with keys 'category', 'key', 'value'. "
        f"category MUST be one of {list(CATEGORIES)}. "
        "Rules:\n"
        "- architecture: tech stack / library / DB / pattern choices (e.g., 'Use PostgreSQL', 'React frontend')\n"
        "- bug_fix: things the user states are fixed/resolved (e.g., 'Fixed login API bug')\n"
        "- feature: feature requests (e.g., 'Add dark mode')\n"
        "- documentation: notes the user explicitly wants remembered\n"
        "- If the message is just a question or has no concrete fact, return [].\n"
        "- 'key' = short label (<=60 chars). 'value' = concise sentence (<=200 chars).\n"
        "Return ONLY the JSON array, no prose, no markdown fences."
    )
    chat = _make_chat(f"extract-{uuid.uuid4()}", sys)
    try:
        resp = await chat.send_message(UserMessage(text=user_text))
    except Exception as e:
        logger.exception(f"extract failed: {e}")
        return []
    txt = resp.strip()
    # Strip code fences if present
    m = re.search(r"\[[\s\S]*\]", txt)
    if not m:
        return []
    try:
        items = json.loads(m.group(0))
    except Exception:
        return []
    cleaned = []
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        cat = it.get("category")
        key = (it.get("key") or "").strip()
        val = (it.get("value") or "").strip()
        if cat in CATEGORIES and key and val:
            cleaned.append({"category": cat, "key": key[:120], "value": val[:2000]})
    return cleaned


async def generate_answer(session_id: str, user_text: str, memories: List[dict], history: List[dict]) -> str:
    """Generate the AI coding-assistant answer with retrieved memory injected."""
    if memories:
        mem_block = "\n".join(
            f"- [{m['category']}] {m['key']}: {m['value']}" for m in memories
        )
    else:
        mem_block = "(no prior project memory)"

    system_message = (
        "You are Memocode, a persistent AI software engineer assistant. "
        "You always answer in the context of the user's stored PROJECT MEMORY below. "
        "When the user asks 'why' a decision was made, cite the specific memory items. "
        "When generating code, conform to the project's stored architecture choices. "
        "Use markdown. Use fenced code blocks with language tags.\n\n"
        f"=== PROJECT MEMORY ===\n{mem_block}\n=== END MEMORY ==="
    )
    chat = _make_chat(session_id, system_message)
    # Replay short history (last 6 turns) for continuity
    for h in history[-6:]:
        if h["role"] == "user":
            await chat.send_message(UserMessage(text=h["content"]))
            # We don't need to keep returns; LlmChat tracks session state internally.
    try:
        return await chat.send_message(UserMessage(text=user_text))
    except Exception as e:
        logger.exception(f"gemini answer failed: {e}")
        raise HTTPException(status_code=502, detail=f"AI generation failed: {e}")


# -------------------- Routes: auth --------------------
@api.post("/auth/register", response_model=TokenOut)
async def register(body: RegisterIn):
    existing = await db.users.find_one({"email": body.email.lower()})
    if existing:
        raise HTTPException(status_code=409, detail="Email already registered")
    user_id = str(uuid.uuid4())
    doc = {
        "id": user_id,
        "email": body.email.lower(),
        "name": body.name.strip(),
        "password_hash": hash_password(body.password),
        "created_at": now_iso(),
    }
    await db.users.insert_one(doc)
    public = {k: doc[k] for k in ("id", "email", "name", "created_at")}
    return TokenOut(token=make_token(user_id), user=UserPublic(**public))


@api.post("/auth/login", response_model=TokenOut)
async def login(body: LoginIn):
    user = await db.users.find_one({"email": body.email.lower()})
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid credentials")
    public = {k: user[k] for k in ("id", "email", "name", "created_at")}
    return TokenOut(token=make_token(user["id"]), user=UserPublic(**public))


@api.get("/auth/me", response_model=UserPublic)
async def me(user=Depends(get_current_user)):
    return UserPublic(**{k: user[k] for k in ("id", "email", "name", "created_at")})


# -------------------- Routes: memories --------------------
@api.get("/memories", response_model=List[Memory])
async def list_memories(user=Depends(get_current_user), category: Optional[str] = None):
    q = {"user_id": user["id"]}
    if category and category in CATEGORIES:
        q["category"] = category
    docs = await db.memories.find(q, {"_id": 0}).sort("created_at", -1).to_list(500)
    return [Memory(**d) for d in docs]


@api.post("/memories", response_model=Memory, status_code=201)
async def create_memory(body: MemoryCreate, user=Depends(get_current_user)):
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "category": body.category,
        "key": body.key.strip(),
        "value": body.value.strip(),
        "source": "user",
        "created_at": now_iso(),
    }
    doc["embedding"] = _embed(_memory_text(doc))
    await db.memories.insert_one(doc)
    return Memory(**doc)


@api.patch("/memories/{mem_id}", response_model=Memory)
async def update_memory(mem_id: str, body: MemoryUpdate, user=Depends(get_current_user)):
    doc = await db.memories.find_one({"id": mem_id, "user_id": user["id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Memory not found")
    upd = {k: v for k, v in body.model_dump(exclude_none=True).items()}
    if upd:
        merged = {**doc, **upd}
        upd["embedding"] = _embed(_memory_text(merged))
        await db.memories.update_one({"id": mem_id}, {"$set": upd})
        doc.update(upd)
    return Memory(**doc)


@api.delete("/memories/{mem_id}", status_code=204)
async def delete_memory(mem_id: str, user=Depends(get_current_user)):
    res = await db.memories.delete_one({"id": mem_id, "user_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Memory not found")
    return


@api.get("/memories/search", response_model=List[Memory])
async def search_memories(q: str, user=Depends(get_current_user), limit: int = 10):
    if not q.strip():
        return []
    hits = await retrieve_relevant_memories(user["id"], q, limit=limit)
    return [Memory(**d) for d in hits]


# -------------------- Routes: chat --------------------
@api.get("/chat/sessions", response_model=List[SessionInfo])
async def list_sessions(user=Depends(get_current_user)):
    docs = await db.chat_sessions.find({"user_id": user["id"]}, {"_id": 0}).to_list(200)
    # sort: pinned first, then updated_at desc
    docs.sort(key=lambda d: (1 if d.get("pinned") else 0, d.get("updated_at", "")), reverse=True)
    out = []
    for d in docs:
        out.append(SessionInfo(
            id=d["id"], title=d["title"], pinned=bool(d.get("pinned", False)),
            created_at=d["created_at"], updated_at=d["updated_at"],
        ))
    return out


@api.patch("/chat/sessions/{sid}", response_model=SessionInfo)
async def patch_session(sid: str, body: SessionPatch, user=Depends(get_current_user)):
    doc = await db.chat_sessions.find_one({"id": sid, "user_id": user["id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Session not found")
    upd = {}
    if body.title is not None:
        upd["title"] = body.title.strip()[:120] or doc["title"]
    if body.pinned is not None:
        upd["pinned"] = bool(body.pinned)
    if upd:
        upd["updated_at"] = now_iso()
        await db.chat_sessions.update_one({"id": sid}, {"$set": upd})
        doc.update(upd)
    return SessionInfo(
        id=doc["id"], title=doc["title"], pinned=bool(doc.get("pinned", False)),
        created_at=doc["created_at"], updated_at=doc["updated_at"],
    )


@api.get("/chat/sessions/{sid}/messages", response_model=List[ChatMessage])
async def session_messages(sid: str, user=Depends(get_current_user)):
    docs = await db.chat_messages.find({"user_id": user["id"], "session_id": sid}, {"_id": 0}).sort("created_at", 1).to_list(500)
    return [ChatMessage(**d) for d in docs]


@api.delete("/chat/sessions/{sid}", status_code=204)
async def delete_session(sid: str, user=Depends(get_current_user)):
    await db.chat_sessions.delete_one({"id": sid, "user_id": user["id"]})
    await db.chat_messages.delete_many({"session_id": sid, "user_id": user["id"]})
    return


# ---- shared chat prep helpers (used by /chat and /chat/stream) ----
async def _ensure_session(user_id: str, message: str, session_id: Optional[str]) -> str:
    if not session_id:
        sid = str(uuid.uuid4())
        title = (message.strip()[:48] + ("…" if len(message) > 48 else "")) or "New chat"
        await db.chat_sessions.insert_one({
            "id": sid, "user_id": user_id, "title": title, "pinned": False,
            "created_at": now_iso(), "updated_at": now_iso(),
        })
        return sid
    await db.chat_sessions.update_one(
        {"id": session_id, "user_id": user_id}, {"$set": {"updated_at": now_iso()}}
    )
    return session_id


async def _persist_extracted_memories(user_id: str, message: str) -> List[dict]:
    """Run extraction + dedupe + persist. Returns the list of NEW memory docs saved."""
    extracted = await extract_memories_from_message(message)
    saved: List[dict] = []
    for item in extracted:
        existing = await db.memories.find_one({
            "user_id": user_id, "category": item["category"],
            "key": {"$regex": f"^{re.escape(item['key'])}$", "$options": "i"},
        })
        if existing:
            continue
        doc = {
            "id": str(uuid.uuid4()), "user_id": user_id,
            "category": item["category"], "key": item["key"], "value": item["value"],
            "source": "ai_extracted", "created_at": now_iso(),
        }
        doc["embedding"] = _embed(_memory_text(doc))
        await db.memories.insert_one(doc)
        doc.pop("_id", None)
        saved.append(doc)
    return saved


async def _prepare_chat(user_id: str, message: str, session_id: Optional[str]) -> dict:
    """Resolve session, retrieve memories, extract new ones (in parallel with retrieval).

    Used by the non-streaming /chat endpoint. The streaming endpoint runs
    extraction as a background task instead so the first token can arrive
    ~3s sooner (extraction takes one full Gemini round-trip).
    """
    sid = await _ensure_session(user_id, message, session_id)
    relevant, saved_memories = await asyncio.gather(
        retrieve_relevant_memories(user_id, message, limit=8),
        _persist_extracted_memories(user_id, message),
    )
    if saved_memories:
        relevant = await retrieve_relevant_memories(user_id, message, limit=8)

    history_docs = await db.chat_messages.find(
        {"user_id": user_id, "session_id": sid}, {"_id": 0}
    ).sort("created_at", 1).to_list(20)

    return {"sid": sid, "relevant": relevant, "saved": saved_memories, "history": history_docs}


def _build_system_prompt(memories: List[dict]) -> str:
    if memories:
        mem_block = "\n".join(f"- [{m['category']}] {m['key']}: {m['value']}" for m in memories)
    else:
        mem_block = "(no prior project memory)"
    return (
        "You are Memocode, a persistent AI software engineer assistant. "
        "You always answer in the context of the user's stored PROJECT MEMORY below. "
        "When the user asks 'why' a decision was made, cite the specific memory items. "
        "When generating code, conform to the project's stored architecture choices. "
        "Use markdown. Use fenced code blocks with language tags.\n\n"
        f"=== PROJECT MEMORY ===\n{mem_block}\n=== END MEMORY ==="
    )


@api.post("/chat", response_model=ChatOut)
async def chat_endpoint(body: ChatIn, user=Depends(get_current_user)):
    user_id = user["id"]
    prep = await _prepare_chat(user_id, body.message, body.session_id)
    sid, relevant, saved_memories, history_docs = prep["sid"], prep["relevant"], prep["saved"], prep["history"]
    answer_text = await generate_answer(sid, body.message, relevant, history_docs)

    user_msg = {
        "id": str(uuid.uuid4()), "user_id": user_id, "session_id": sid,
        "role": "user", "content": body.message, "used_memory_ids": [],
        "saved_memory_ids": [m["id"] for m in saved_memories], "created_at": now_iso(),
    }
    asst_msg = {
        "id": str(uuid.uuid4()), "user_id": user_id, "session_id": sid,
        "role": "assistant", "content": answer_text,
        "used_memory_ids": [m["id"] for m in relevant], "saved_memory_ids": [],
        "created_at": now_iso(),
    }
    await db.chat_messages.insert_many([user_msg, asst_msg])

    return ChatOut(
        session_id=sid,
        user_message=ChatMessage(**user_msg),
        assistant_message=ChatMessage(**asst_msg),
        used_memories=[Memory(**m) for m in relevant],
        saved_memories=[Memory(**m) for m in saved_memories],
    )


def _sse(event: str, data: dict) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


@api.post("/chat/stream-token")
async def issue_stream_token(user=Depends(get_current_user)):
    """Issue a short-lived (60s) audience-scoped token for the SSE stream.
    Frontend calls this with the regular bearer JWT, then uses the returned
    token in the `?token=` query param of /chat/stream — keeping the long-lived
    JWT out of URLs and proxy access logs."""
    return {"token": make_stream_token(user["id"]), "ttl": STREAM_TOKEN_TTL_SECONDS}


def _mem_to_dict(m: dict, user_id: str) -> dict:
    return {"id": m["id"], "category": m["category"], "key": m["key"],
            "value": m["value"], "source": m["source"],
            "created_at": m["created_at"], "user_id": user_id}


@api.post("/chat/stream")
async def chat_stream(body: ChatIn, token: str = Query(...)):
    """SSE streaming chat. Auth via short-lived `?token=` (audience='stream')."""
    try:
        user_id = decode_stream_token(token)
    except jwt.PyJWTError as e:
        raise HTTPException(status_code=401, detail=f"Invalid stream token: {e.__class__.__name__}")
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")

    async def gen() -> AsyncGenerator[str, None]:
        try:
            # 1. Ensure session
            sid = await _ensure_session(user_id, body.message, body.session_id)

            # 2. Fire-and-forget memory extraction (Gemini call, ~2-5s).
            #    Runs concurrently with retrieval + streaming; results emitted
            #    via a later `memories_saved` event when the task resolves.
            extract_task = asyncio.create_task(_persist_extracted_memories(user_id, body.message))

            # 3. Retrieve relevant memories (cosine over hashed embeddings)
            relevant = await retrieve_relevant_memories(user_id, body.message, limit=8)

            # 4. Pull short history
            history_docs = await db.chat_messages.find(
                {"user_id": user_id, "session_id": sid}, {"_id": 0}
            ).sort("created_at", 1).to_list(20)

            # 5. Persist the user message
            user_msg = {
                "id": str(uuid.uuid4()), "user_id": user_id, "session_id": sid,
                "role": "user", "content": body.message, "used_memory_ids": [],
                "saved_memory_ids": [], "created_at": now_iso(),
            }
            await db.chat_messages.insert_one(user_msg)
            user_msg.pop("_id", None)

            yield _sse("start", {
                "session_id": sid,
                "user_message": user_msg,
                "used_memories": [_mem_to_dict(m, user_id) for m in relevant],
            })

            # 6. Stream Gemini tokens
            chat = _make_chat(sid, _build_system_prompt(relevant))
            for h in history_docs[-6:]:
                if h["role"] == "user":
                    try:
                        await chat.send_message(UserMessage(text=h["content"]))
                    except Exception:
                        break

            full_text = ""
            try:
                async for ev in chat.stream_message(UserMessage(text=body.message)):
                    if isinstance(ev, TextDelta):
                        full_text += ev.content
                        yield _sse("token", {"delta": ev.content})
                    elif isinstance(ev, StreamDone):
                        break
            except Exception as e:
                logger.exception("stream failed")
                yield _sse("error", {"detail": str(e)})
                return

            # 7. Wait for the extraction task and emit saved memories (if any)
            try:
                saved_memories = await extract_task
            except Exception:
                logger.exception("extraction task failed")
                saved_memories = []
            if saved_memories:
                # Backfill the user message with saved_memory_ids
                ids = [m["id"] for m in saved_memories]
                await db.chat_messages.update_one(
                    {"id": user_msg["id"]}, {"$set": {"saved_memory_ids": ids}}
                )
                yield _sse("memories_saved", {
                    "user_message_id": user_msg["id"],
                    "saved_memories": [_mem_to_dict(m, user_id) for m in saved_memories],
                })

            # 8. Persist the assistant message
            asst_msg = {
                "id": str(uuid.uuid4()), "user_id": user_id, "session_id": sid,
                "role": "assistant", "content": full_text,
                "used_memory_ids": [m["id"] for m in relevant], "saved_memory_ids": [],
                "created_at": now_iso(),
            }
            await db.chat_messages.insert_one(asst_msg)
            asst_msg.pop("_id", None)
            yield _sse("done", {"assistant_message": asst_msg})
        except Exception as e:
            logger.exception("stream outer failed")
            yield _sse("error", {"detail": str(e)})

    return StreamingResponse(
        gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"},
    )


@api.get("/")
async def root():
    return {"app": "Memocode", "model": GEMINI_MODEL, "ok": True}


app.include_router(api)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def on_startup():
    # Clean up legacy demo accounts, seed canonical one
    await db.users.delete_many({"email": "demo@memocoder.ai"})
    demo_email = "demo@memocode.ai"
    existing = await db.users.find_one({"email": demo_email})
    if not existing:
        uid = str(uuid.uuid4())
        await db.users.insert_one({
            "id": uid, "email": demo_email, "name": "Demo User",
            "password_hash": hash_password("Demo@1234"),
            "created_at": now_iso(),
        })
        logger.info("Seeded demo user demo@memocode.ai / Demo@1234")
    # Backfill embeddings for legacy memories
    cursor = db.memories.find({"embedding": {"$exists": False}}, {"_id": 0})
    backfilled = 0
    async for d in cursor:
        emb = _embed(_memory_text(d))
        await db.memories.update_one({"id": d["id"]}, {"$set": {"embedding": emb}})
        backfilled += 1
    if backfilled:
        logger.info(f"Backfilled embeddings for {backfilled} memories")


@app.on_event("shutdown")
async def on_shutdown():
    client.close()
