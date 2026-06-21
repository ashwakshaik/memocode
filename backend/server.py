"""MemoCoder AI - Persistent Memory Software Engineer Backend."""
import os
import re
import json
import uuid
import logging
from pathlib import Path
from datetime import datetime, timezone, timedelta
from typing import List, Optional, Literal

import jwt
import bcrypt
from dotenv import load_dotenv
from fastapi import FastAPI, APIRouter, HTTPException, Depends, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr, ConfigDict

from emergentintegrations.llm.chat import LlmChat, UserMessage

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
    created_at: str
    updated_at: str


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


# -------------------- Memory retrieval (keyword scoring) --------------------
def _tokenize(text: str) -> set:
    return {t for t in re.findall(r"[a-zA-Z0-9_]{3,}", text.lower())}


async def retrieve_relevant_memories(user_id: str, query: str, limit: int = 8) -> List[dict]:
    """Score all user memories by keyword overlap + recency, return top N."""
    docs = await db.memories.find({"user_id": user_id}, {"_id": 0}).to_list(500)
    if not docs:
        return []
    q_tokens = _tokenize(query)

    def score(doc):
        mem_tokens = _tokenize(f"{doc['key']} {doc['value']} {doc['category']}")
        overlap = len(q_tokens & mem_tokens)
        return overlap

    scored = [(score(d), d) for d in docs]
    scored.sort(key=lambda x: (x[0], x[1]["created_at"]), reverse=True)
    # Always include up to `limit` memories; if no overlap, fall back to most-recent
    top = [d for s, d in scored if s > 0][:limit]
    if not top:
        top = [d for _, d in scored[:limit]]
    return top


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
    await db.memories.insert_one(doc)
    return Memory(**doc)


@api.patch("/memories/{mem_id}", response_model=Memory)
async def update_memory(mem_id: str, body: MemoryUpdate, user=Depends(get_current_user)):
    doc = await db.memories.find_one({"id": mem_id, "user_id": user["id"]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Memory not found")
    upd = {k: v for k, v in body.model_dump(exclude_none=True).items()}
    if upd:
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
    docs = await db.chat_sessions.find({"user_id": user["id"]}, {"_id": 0}).sort("updated_at", -1).to_list(100)
    return [SessionInfo(**{k: d[k] for k in ("id", "title", "created_at", "updated_at")}) for d in docs]


@api.get("/chat/sessions/{sid}/messages", response_model=List[ChatMessage])
async def session_messages(sid: str, user=Depends(get_current_user)):
    docs = await db.chat_messages.find({"user_id": user["id"], "session_id": sid}, {"_id": 0}).sort("created_at", 1).to_list(500)
    return [ChatMessage(**d) for d in docs]


@api.delete("/chat/sessions/{sid}", status_code=204)
async def delete_session(sid: str, user=Depends(get_current_user)):
    await db.chat_sessions.delete_one({"id": sid, "user_id": user["id"]})
    await db.chat_messages.delete_many({"session_id": sid, "user_id": user["id"]})
    return


@api.post("/chat", response_model=ChatOut)
async def chat_endpoint(body: ChatIn, user=Depends(get_current_user)):
    user_id = user["id"]
    # Resolve / create session
    sid = body.session_id
    if not sid:
        sid = str(uuid.uuid4())
        title = (body.message.strip()[:48] + ("…" if len(body.message) > 48 else "")) or "New chat"
        await db.chat_sessions.insert_one({
            "id": sid, "user_id": user_id, "title": title,
            "created_at": now_iso(), "updated_at": now_iso(),
        })
    else:
        await db.chat_sessions.update_one(
            {"id": sid, "user_id": user_id}, {"$set": {"updated_at": now_iso()}}
        )

    # 1. retrieve relevant memories
    relevant = await retrieve_relevant_memories(user_id, body.message, limit=8)

    # 2. pull short history
    history_docs = await db.chat_messages.find(
        {"user_id": user_id, "session_id": sid}, {"_id": 0}
    ).sort("created_at", 1).to_list(20)

    # 3. extract & save new memories from user message (in parallel-ish, but we await)
    extracted = await extract_memories_from_message(body.message)
    saved_memories: List[dict] = []
    for item in extracted:
        # de-dupe by (category, key) per user
        existing = await db.memories.find_one(
            {"user_id": user_id, "category": item["category"], "key": {"$regex": f"^{re.escape(item['key'])}$", "$options": "i"}}
        )
        if existing:
            continue
        doc = {
            "id": str(uuid.uuid4()),
            "user_id": user_id,
            "category": item["category"],
            "key": item["key"],
            "value": item["value"],
            "source": "ai_extracted",
            "created_at": now_iso(),
        }
        await db.memories.insert_one(doc)
        saved_memories.append(doc)

    # Re-retrieve to include just-saved items
    if saved_memories:
        relevant = await retrieve_relevant_memories(user_id, body.message, limit=8)

    # 4. generate answer
    answer_text = await generate_answer(sid, body.message, relevant, history_docs)

    # 5. persist messages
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


@app.on_event("shutdown")
async def on_shutdown():
    client.close()
