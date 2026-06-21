"""Memocode backend test suite — auth, memories (with embedding/search), chat, sessions, SSE stream."""
import os
import json
import uuid
import pytest
import requests

def _load_frontend_env():
    p = "/app/frontend/.env"
    if os.path.exists(p):
        with open(p) as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip())
_load_frontend_env()
BASE_URL = os.environ["REACT_APP_BACKEND_URL"].rstrip("/")
API = f"{BASE_URL}/api"

DEMO_EMAIL = "demo@memocode.ai"
DEMO_PASS = "Demo@1234"


@pytest.fixture(scope="module")
def session():
    s = requests.Session()
    s.headers.update({"Content-Type": "application/json"})
    return s


@pytest.fixture(scope="module")
def demo_token(session):
    r = session.post(f"{API}/auth/login", json={"email": DEMO_EMAIL, "password": DEMO_PASS}, timeout=20)
    assert r.status_code == 200, f"login failed: {r.status_code} {r.text}"
    return r.json()["token"]


@pytest.fixture(scope="module")
def auth_headers(demo_token):
    return {"Authorization": f"Bearer {demo_token}", "Content-Type": "application/json"}


# ---- Auth ----
class TestAuth:
    def test_root(self, session):
        r = session.get(f"{API}/", timeout=10)
        assert r.status_code == 200
        assert r.json().get("ok") is True

    def test_login_invalid(self, session):
        r = session.post(f"{API}/auth/login", json={"email": DEMO_EMAIL, "password": "wrong"}, timeout=10)
        assert r.status_code == 401

    def test_register_and_me(self, session):
        email = f"test_{uuid.uuid4().hex[:10]}@memocode.ai"
        r = session.post(f"{API}/auth/register", json={"email": email, "password": "Pass@1234", "name": "Test User"}, timeout=15)
        assert r.status_code == 200, r.text
        data = r.json()
        assert data["user"]["email"] == email
        token = data["token"]
        me = session.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {token}"}, timeout=10)
        assert me.status_code == 200
        assert me.json()["email"] == email

    def test_register_duplicate(self, session):
        r = session.post(f"{API}/auth/register", json={"email": DEMO_EMAIL, "password": "Pass@1234", "name": "x"}, timeout=10)
        assert r.status_code == 409

    def test_me_no_token(self, session):
        r = session.get(f"{API}/auth/me", timeout=10)
        assert r.status_code in (401, 403)


# ---- Memory CRUD + embedding-based semantic search ----
class TestMemories:
    created_ids = []

    def test_create_memory(self, session, auth_headers):
        payload = {"category": "architecture", "key": "TEST_PG_KEY", "value": "Use PostgreSQL for the database"}
        r = session.post(f"{API}/memories", json=payload, headers=auth_headers, timeout=10)
        assert r.status_code == 201, r.text
        data = r.json()
        assert data["key"] == "TEST_PG_KEY"
        assert data["source"] == "user"
        TestMemories.created_ids.append(data["id"])

    def test_list_memories_includes_created(self, session, auth_headers):
        r = session.get(f"{API}/memories", headers=auth_headers, timeout=10)
        assert r.status_code == 200
        ids = [m["id"] for m in r.json()]
        assert TestMemories.created_ids[0] in ids

    def test_filter_by_category(self, session, auth_headers):
        r = session.get(f"{API}/memories?category=architecture", headers=auth_headers, timeout=10)
        assert r.status_code == 200
        assert all(m["category"] == "architecture" for m in r.json())

    def test_patch_memory(self, session, auth_headers):
        mid = TestMemories.created_ids[0]
        r = session.patch(f"{API}/memories/{mid}", json={"value": "Use PostgreSQL v16"}, headers=auth_headers, timeout=10)
        assert r.status_code == 200
        assert r.json()["value"] == "Use PostgreSQL v16"
        lst = session.get(f"{API}/memories", headers=auth_headers, timeout=10).json()
        match = next((m for m in lst if m["id"] == mid), None)
        assert match and match["value"] == "Use PostgreSQL v16"

    def test_semantic_search_ranks_correct_memory(self, session, auth_headers):
        """Create 3 distinct memories then verify semantic queries rank the correct one first."""
        # Create JWT auth + React frontend memories alongside existing PG one
        for payload in [
            {"category": "architecture", "key": "TEST_AUTH_KEY", "value": "JWT Authentication with bcrypt password hashing"},
            {"category": "architecture", "key": "TEST_FE_KEY", "value": "React Frontend with TailwindCSS for styling"},
        ]:
            r = session.post(f"{API}/memories", json=payload, headers=auth_headers, timeout=10)
            assert r.status_code == 201
            TestMemories.created_ids.append(r.json()["id"])

        cases = [
            ("what database are we using", ["postgres", "database"]),
            ("how is auth handled", ["auth", "jwt"]),
            ("frontend stack", ["frontend", "react"]),
        ]
        for q, keywords in cases:
            r = session.get(f"{API}/memories/search", params={"q": q}, headers=auth_headers, timeout=15)
            assert r.status_code == 200, r.text
            results = r.json()
            assert results, f"no results for query: {q}"
            # The top-ranked memory must be semantically relevant
            top = results[0]
            blob = (top["key"] + " " + top["value"] + " " + top["category"]).lower()
            assert any(kw in blob for kw in keywords), \
                f"query '{q}' expected top result to contain one of {keywords}, got top='{top['key']}: {top['value']}'"

    def test_delete_memory(self, session, auth_headers):
        for mid in TestMemories.created_ids:
            r = session.delete(f"{API}/memories/{mid}", headers=auth_headers, timeout=10)
            assert r.status_code == 204
        TestMemories.created_ids = []

    def test_delete_unknown(self, session, auth_headers):
        r = session.delete(f"{API}/memories/{uuid.uuid4()}", headers=auth_headers, timeout=10)
        assert r.status_code == 404


# ---- Chat sessions: rename + pin/star ----
class TestChatSessions:
    session_id = None

    def test_create_session_via_chat(self, session, auth_headers):
        r = session.post(f"{API}/chat", json={"message": "TEST_SESSION init"}, headers=auth_headers, timeout=120)
        assert r.status_code == 200, r.text
        TestChatSessions.session_id = r.json()["session_id"]

    def test_patch_rename(self, session, auth_headers):
        sid = TestChatSessions.session_id
        r = session.patch(f"{API}/chat/sessions/{sid}", json={"title": "Renamed Test Session"}, headers=auth_headers, timeout=10)
        assert r.status_code == 200, r.text
        assert r.json()["title"] == "Renamed Test Session"

    def test_patch_pin(self, session, auth_headers):
        sid = TestChatSessions.session_id
        r = session.patch(f"{API}/chat/sessions/{sid}", json={"pinned": True}, headers=auth_headers, timeout=10)
        assert r.status_code == 200
        assert r.json()["pinned"] is True

    def test_pinned_sessions_first(self, session, auth_headers):
        # create a 2nd session that should appear AFTER the pinned one
        r2 = session.post(f"{API}/chat", json={"message": "TEST_SESSION second"}, headers=auth_headers, timeout=120)
        assert r2.status_code == 200
        sid2 = r2.json()["session_id"]
        r = session.get(f"{API}/chat/sessions", headers=auth_headers, timeout=10)
        assert r.status_code == 200
        sessions_list = r.json()
        # Find index of pinned vs unpinned
        ids = [s["id"] for s in sessions_list]
        assert TestChatSessions.session_id in ids and sid2 in ids
        idx_pinned = ids.index(TestChatSessions.session_id)
        idx_other = ids.index(sid2)
        assert idx_pinned < idx_other, f"pinned session should come first; got pinned at {idx_pinned}, other at {idx_other}"
        # cleanup secondary
        session.delete(f"{API}/chat/sessions/{sid2}", headers=auth_headers, timeout=10)

    def test_patch_unknown_session(self, session, auth_headers):
        r = session.patch(f"{API}/chat/sessions/{uuid.uuid4()}", json={"pinned": True}, headers=auth_headers, timeout=10)
        assert r.status_code == 404

    def test_cleanup_session(self, session, auth_headers):
        r = session.delete(f"{API}/chat/sessions/{TestChatSessions.session_id}", headers=auth_headers, timeout=10)
        assert r.status_code == 204


# ---- SSE Streaming chat ----
class TestChatStream:
    def test_stream_token_issued_with_ttl(self, session, auth_headers):
        """POST /chat/stream-token requires bearer JWT and returns {token, ttl:60}."""
        r = session.post(f"{API}/chat/stream-token", headers=auth_headers, timeout=10)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "token" in data and isinstance(data["token"], str) and len(data["token"]) > 20
        assert data.get("ttl") == 60

    def test_stream_token_requires_bearer(self, session):
        r = session.post(f"{API}/chat/stream-token", timeout=10)
        assert r.status_code in (401, 403)

    def test_long_jwt_rejected_by_stream(self, demo_token):
        """Long-lived bearer JWT must be REJECTED by /chat/stream (audience scoping)."""
        url = f"{API}/chat/stream?token={demo_token}"
        r = requests.post(url, json={"message": "hi"}, timeout=15,
                          headers={"Content-Type": "application/json"})
        assert r.status_code == 401, f"long JWT must be rejected, got {r.status_code} {r.text[:200]}"

    def test_stream_invalid_token(self):
        url = f"{API}/chat/stream?token=invalid.jwt.token"
        r = requests.post(url, json={"message": "hi"}, timeout=10)
        assert r.status_code == 401

    def test_stream_flow_with_short_token(self, session, demo_token, auth_headers):
        """Full SSE flow: start → token+ → (memories_saved?) → done. Order matters."""
        # 1. Mint short-lived stream token
        tk_resp = session.post(f"{API}/chat/stream-token", headers=auth_headers, timeout=10)
        assert tk_resp.status_code == 200
        stream_token = tk_resp.json()["token"]

        url = f"{API}/chat/stream?token={stream_token}"
        # Use an extractable message so we exercise memories_saved + saved_memory_ids backfill
        payload = {"message": "TEST_FEATURE Please add a CSV export button to the dashboard."}
        events_in_order = []
        assistant_message = None
        start_data = None
        memories_saved_data = None
        token_count = 0
        with requests.post(url, json=payload, stream=True, timeout=180,
                           headers={"Content-Type": "application/json"}) as r:
            assert r.status_code == 200, r.text
            assert "text/event-stream" in r.headers.get("Content-Type", "")
            current_event = None
            for raw in r.iter_lines(decode_unicode=True):
                if raw is None:
                    continue
                if raw.startswith("event:"):
                    current_event = raw.split(":", 1)[1].strip()
                elif raw.startswith("data:"):
                    data_str = raw.split(":", 1)[1].strip()
                    try:
                        data = json.loads(data_str)
                    except Exception:
                        continue
                    events_in_order.append(current_event)
                    if current_event == "start":
                        start_data = data
                    elif current_event == "token":
                        token_count += 1
                    elif current_event == "memories_saved":
                        memories_saved_data = data
                    elif current_event == "done":
                        assistant_message = data.get("assistant_message")
                        break
                    elif current_event == "error":
                        pytest.fail(f"stream emitted error: {data}")

        assert "start" in events_in_order, f"missing start; got {events_in_order[:5]}"
        assert token_count > 0, "no token events received"
        assert "done" in events_in_order, f"missing done; got {events_in_order[-5:]}"
        # Ordering: start must come first; done must be last
        assert events_in_order.index("start") == 0
        assert events_in_order[-1] == "done"
        # memories_saved (if present) must come AFTER all tokens and BEFORE done
        if "memories_saved" in events_in_order:
            ms_idx = events_in_order.index("memories_saved")
            last_token_idx = max(i for i, e in enumerate(events_in_order) if e == "token")
            assert ms_idx > last_token_idx, "memories_saved should arrive after token stream"
            assert ms_idx < events_in_order.index("done")

        assert start_data and "session_id" in start_data and "user_message" in start_data
        assert "used_memories" in start_data
        assert assistant_message and assistant_message.get("role") == "assistant"
        assert len(assistant_message.get("content", "")) > 0

        sid = start_data["session_id"]
        # Verify persistence + saved_memory_ids backfill on the user message
        msgs_resp = session.get(f"{API}/chat/sessions/{sid}/messages", headers=auth_headers, timeout=10)
        assert msgs_resp.status_code == 200
        msgs = msgs_resp.json()
        assert any(m["role"] == "assistant" and m["content"] == assistant_message["content"] for m in msgs)
        if memories_saved_data:
            saved_ids = [m["id"] for m in memories_saved_data.get("saved_memories", [])]
            user_msg_id = memories_saved_data["user_message_id"]
            persisted_user = next((m for m in msgs if m["id"] == user_msg_id), None)
            assert persisted_user, "user message id from memories_saved not found in DB"
            assert set(saved_ids).issubset(set(persisted_user.get("saved_memory_ids", []))), \
                f"saved_memory_ids not backfilled: expected {saved_ids}, got {persisted_user.get('saved_memory_ids')}"

        # cleanup
        session.delete(f"{API}/chat/sessions/{sid}", headers=auth_headers, timeout=10)


# ---- Cleanup TEST_ memories ----
@pytest.fixture(scope="session", autouse=True)
def final_cleanup():
    yield
    try:
        s = requests.Session()
        login = s.post(f"{API}/auth/login", json={"email": DEMO_EMAIL, "password": DEMO_PASS}, timeout=10)
        if login.status_code == 200:
            token = login.json()["token"]
            h = {"Authorization": f"Bearer {token}"}
            mems = s.get(f"{API}/memories", headers=h, timeout=10).json()
            for m in mems:
                if m.get("key", "").startswith("TEST_"):
                    s.delete(f"{API}/memories/{m['id']}", headers=h, timeout=10)
            sess = s.get(f"{API}/chat/sessions", headers=h, timeout=10).json()
            for ses in sess:
                if "TEST_SESSION" in ses.get("title", "") or "Renamed Test" in ses.get("title", ""):
                    s.delete(f"{API}/chat/sessions/{ses['id']}", headers=h, timeout=10)
    except Exception:
        pass
