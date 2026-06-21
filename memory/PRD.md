# MemoCoder AI — Persistent Memory Software Engineer

## Original Problem Statement
Build an AI coding assistant for Quackathon Track 1 ("The Sentient Workspace") that remembers previous project decisions, bug fixes, architecture choices, and conversations across sessions. Unlike ordinary AI assistants, MemoCoder retrieves past context before generating responses.

## Architecture
- **Frontend**: React 19 + React Router + Tailwind CSS + shadcn/ui + Phosphor Icons + react-markdown + react-syntax-highlighter
- **Backend**: FastAPI + Motor (async MongoDB) + JWT auth + bcrypt
- **AI**: Gemini 3.1 Pro Preview via `emergentintegrations.LlmChat` (Emergent Universal LLM key)
- **Persistence**: MongoDB collections — `users`, `memories`, `chat_sessions`, `chat_messages`
- **Memory retrieval**: keyword-overlap scoring on user's full memory set; falls back to recency
- **Auto-extraction**: Gemini call before answer extracts structured `{category, key, value}` items from user messages, deduped on `(category, key)` per user

## Personas
- **Solo dev / hackathon builder** — wants their AI assistant to remember architecture decisions across sessions.
- **Tech-lead** — uses the memory store as a single source of truth for "why we made this choice".

## Core Requirements (static)
1. Persistent multi-user memory per account
2. Categorised memories: `architecture`, `bug_fix`, `feature`, `documentation`
3. Memory retrieval injected into every AI prompt
4. Auto-categorisation from user messages
5. "Why?" feature surfacing cited memories
6. Dark theme · black background · yellow accents

## What's Been Implemented (2026-02)
- JWT auth (register / login / me) with seeded demo user `demo@memocoder.ai / Demo@1234`
- Memory CRUD + keyword search (`/api/memories`, `/api/memories/search`)
- Chat endpoint: retrieves memory → extracts new memories → generates Gemini 3.1 Pro answer → persists user/assistant turns
- Sidebar: project memory list, category filters with counts, manual add form, delete, AI-extracted badge, just-saved pulse
- Chat: welcome screen with quick prompts, streaming-style markdown responses, syntax-highlighted code blocks, "why · N" slide-out panel showing cited memories
- Persistence verified across reload + re-login
- Dark theme with IBM Plex Sans / Manrope / JetBrains Mono fonts, yellow `#FACC15` accents, category color coding
- Backend pytest suite (16/16) + frontend Playwright e2e (all critical flows green)

## Prioritized Backlog
**P1**
- Streaming SSE responses (currently full-response) — emergentintegrations `stream_message`
- Parallelise extract + answer Gemini calls (asyncio.gather)
- Per-session sidebar (list chat sessions, rename, delete)

**P2**
- Embeddings-based semantic retrieval (Gemini embeddings) for better relevance
- Memory edit-in-place
- Export project memory as Markdown
- Sharing / collaboration (team workspaces)

**P3**
- Slack / GitHub integration to ingest decisions from PRs and issues
- Voice input
- Public marketing page

## Next Tasks
1. Hook streaming via `LlmChat.stream_message` + SSE
2. Add chat-session list UI in header (currently only "New chat" button)
3. Embed memory contents with Gemini embeddings → similarity search
