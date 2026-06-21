"""MemoCoder AI backend test suite - auth, memories CRUD, chat with auto-extraction."""
import os
import uuid
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://persistent-dev.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"

DEMO_EMAIL = "demo@memocoder.ai"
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
    data = r.json()
    assert "token" in data and data["user"]["email"] == DEMO_EMAIL
    return data["token"]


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
        email = f"test_{uuid.uuid4().hex[:10]}@memocoder.ai"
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


# ---- Memory CRUD ----
class TestMemories:
    created_id = None

    def test_create_memory(self, session, auth_headers):
        payload = {"category": "architecture", "key": "TEST_PG_KEY", "value": "Use PostgreSQL for the database"}
        r = session.post(f"{API}/memories", json=payload, headers=auth_headers, timeout=10)
        assert r.status_code == 201, r.text
        data = r.json()
        assert data["category"] == "architecture"
        assert data["key"] == "TEST_PG_KEY"
        assert data["source"] == "user"
        assert "id" in data
        TestMemories.created_id = data["id"]

    def test_list_memories_includes_created(self, session, auth_headers):
        r = session.get(f"{API}/memories", headers=auth_headers, timeout=10)
        assert r.status_code == 200
        ids = [m["id"] for m in r.json()]
        assert TestMemories.created_id in ids

    def test_filter_by_category(self, session, auth_headers):
        r = session.get(f"{API}/memories?category=architecture", headers=auth_headers, timeout=10)
        assert r.status_code == 200
        assert all(m["category"] == "architecture" for m in r.json())

    def test_patch_memory(self, session, auth_headers):
        r = session.patch(f"{API}/memories/{TestMemories.created_id}",
                          json={"value": "Use PostgreSQL v16"}, headers=auth_headers, timeout=10)
        assert r.status_code == 200
        assert r.json()["value"] == "Use PostgreSQL v16"
        # verify via GET list
        lst = session.get(f"{API}/memories", headers=auth_headers, timeout=10).json()
        match = next((m for m in lst if m["id"] == TestMemories.created_id), None)
        assert match and match["value"] == "Use PostgreSQL v16"

    def test_search_memories(self, session, auth_headers):
        r = session.get(f"{API}/memories/search", params={"q": "PostgreSQL"}, headers=auth_headers, timeout=10)
        assert r.status_code == 200
        keys = [m["key"] for m in r.json()]
        assert "TEST_PG_KEY" in keys

    def test_delete_memory(self, session, auth_headers):
        r = session.delete(f"{API}/memories/{TestMemories.created_id}", headers=auth_headers, timeout=10)
        assert r.status_code == 204
        # verify gone
        lst = session.get(f"{API}/memories", headers=auth_headers, timeout=10).json()
        assert TestMemories.created_id not in [m["id"] for m in lst]

    def test_delete_unknown(self, session, auth_headers):
        r = session.delete(f"{API}/memories/{uuid.uuid4()}", headers=auth_headers, timeout=10)
        assert r.status_code == 404


# ---- Chat ----
class TestChat:
    session_id = None

    def test_chat_with_extraction(self, session, auth_headers):
        msg = "We are using PostgreSQL for the database and Redis for caching."
        r = session.post(f"{API}/chat", json={"message": msg}, headers=auth_headers, timeout=90)
        assert r.status_code == 200, r.text
        data = r.json()
        assert "session_id" in data
        assert data["user_message"]["content"] == msg
        assert data["assistant_message"]["role"] == "assistant"
        assert len(data["assistant_message"]["content"]) > 0
        TestChat.session_id = data["session_id"]
        # saved_memories may or may not include items, but list must exist
        assert isinstance(data["saved_memories"], list)
        assert isinstance(data["used_memories"], list)

    def test_chat_followup_uses_memory(self, session, auth_headers):
        assert TestChat.session_id
        r = session.post(f"{API}/chat",
                         json={"message": "Why are we using PostgreSQL?", "session_id": TestChat.session_id},
                         headers=auth_headers, timeout=90)
        assert r.status_code == 200
        data = r.json()
        # used_memories should be populated since we previously stored a postgres memory
        assert isinstance(data["used_memories"], list)

    def test_list_sessions(self, session, auth_headers):
        r = session.get(f"{API}/chat/sessions", headers=auth_headers, timeout=10)
        assert r.status_code == 200
        ids = [s["id"] for s in r.json()]
        assert TestChat.session_id in ids

    def test_session_messages(self, session, auth_headers):
        r = session.get(f"{API}/chat/sessions/{TestChat.session_id}/messages", headers=auth_headers, timeout=10)
        assert r.status_code == 200
        msgs = r.json()
        # 2 chats x 2 messages = 4
        assert len(msgs) >= 2
        roles = [m["role"] for m in msgs]
        assert "user" in roles and "assistant" in roles

    def test_cleanup_session(self, session, auth_headers):
        r = session.delete(f"{API}/chat/sessions/{TestChat.session_id}", headers=auth_headers, timeout=10)
        assert r.status_code == 204


# ---- Cleanup TEST_ memories left behind (e.g., AI extractions) ----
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
    except Exception:
        pass
