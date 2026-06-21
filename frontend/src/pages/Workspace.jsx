import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { CATEGORIES, catMeta } from "../lib/categories";
import { toast } from "sonner";
import {
  Terminal, SignOut, Plus, Trash, PaperPlaneTilt, Brain,
  Question, X, ChatCircleDots, ArrowClockwise, CircleNotch, Star, PencilSimple, Check,
} from "@phosphor-icons/react";
import ReactMarkdown from "react-markdown";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vscDarkPlus } from "react-syntax-highlighter/dist/esm/styles/prism";
import { API_BASE } from "../lib/api";

const SYNTAX_CUSTOM_STYLE = { margin: 0, padding: "1rem", background: "#0a0a0a", fontSize: 13 };
const MD_COMPONENTS = {
  code: (props) => <CodeBlock {...props} />,
  p: ({ children }) => <div className="my-2">{children}</div>,
};

function MemoryChip({ mem, onClick, justSaved }) {
  const meta = catMeta(mem.category);
  return (
    <button
      data-testid={`memory-chip-${mem.id}`}
      onClick={() => onClick?.(mem)}
      className={`w-full text-left bg-neutral-900/50 border border-transparent hover:border-neutral-700 hover:bg-neutral-800 transition-all p-3 rounded-md flex flex-col gap-1.5 group ${
        justSaved ? "ring-1 ring-yellow-400/60 animate-pulse" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-[10px] font-mono tracking-[0.1em] uppercase px-1.5 py-0.5 rounded border"
          style={{ color: meta.color, background: meta.bg, borderColor: meta.border }}
        >
          {meta.label}
        </span>
        {mem.source === "ai_extracted" && (
          <span className="text-[9px] font-mono text-yellow-400/80">AI</span>
        )}
      </div>
      <div className="text-sm text-neutral-200 font-medium leading-snug line-clamp-1">{mem.key}</div>
      <div className="text-xs text-neutral-500 leading-snug line-clamp-2">{mem.value}</div>
    </button>
  );
}

function AddMemoryForm({ onCreate, onClose }) {
  const [form, setForm] = useState({ category: "architecture", key: "", value: "" });
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onCreate(form);
      setForm({ category: "architecture", key: "", value: "" });
      onClose();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Failed to save");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="p-3 bg-neutral-900 border border-neutral-800 rounded-md space-y-2.5" data-testid="add-memory-form">
      <select
        data-testid="add-memory-category-select"
        value={form.category}
        onChange={(e) => setForm({ ...form, category: e.target.value })}
        className="w-full bg-neutral-950 border border-neutral-800 rounded px-2 py-1.5 text-xs font-mono text-neutral-200 focus:border-yellow-400 outline-none"
      >
        {CATEGORIES.map((c) => (
          <option key={c.id} value={c.id}>{c.label}</option>
        ))}
      </select>
      <input
        data-testid="add-memory-key-input"
        required maxLength={120}
        value={form.key}
        onChange={(e) => setForm({ ...form, key: e.target.value })}
        placeholder="key, e.g. React Frontend"
        className="w-full bg-neutral-950 border border-neutral-800 rounded px-2 py-1.5 text-xs text-neutral-200 placeholder:text-neutral-600 focus:border-yellow-400 outline-none"
      />
      <textarea
        data-testid="add-memory-value-input"
        required maxLength={2000} rows={2}
        value={form.value}
        onChange={(e) => setForm({ ...form, value: e.target.value })}
        placeholder="value / description"
        className="w-full bg-neutral-950 border border-neutral-800 rounded px-2 py-1.5 text-xs text-neutral-200 placeholder:text-neutral-600 focus:border-yellow-400 outline-none resize-none"
      />
      <div className="flex gap-2">
        <button type="submit" disabled={busy} data-testid="add-memory-submit-button" className="flex-1 bg-yellow-400 hover:bg-yellow-500 disabled:opacity-50 text-black text-xs font-semibold py-1.5 rounded">
          {busy ? "Saving…" : "Save memory"}
        </button>
        <button type="button" onClick={onClose} data-testid="add-memory-cancel-button" className="px-3 text-xs text-neutral-400 hover:text-neutral-200">
          Cancel
        </button>
      </div>
    </form>
  );
}

function SessionRow({ s, current, onSelect, onDelete, onRename, onTogglePin }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(s.title);
  const commit = () => {
    const t = draft.trim();
    if (t && t !== s.title) onRename(s, t);
    setEditing(false);
  };
  return (
    <div className="relative group flex items-stretch gap-1">
      <button
        data-testid={`pin-session-${s.id}`}
        onClick={(e) => { e.stopPropagation(); onTogglePin(s); }}
        className={`w-6 shrink-0 flex items-center justify-center rounded transition-colors ${
          s.pinned ? "text-yellow-400" : "text-neutral-600 hover:text-yellow-400 opacity-0 group-hover:opacity-100"
        }`}
        title={s.pinned ? "Unpin" : "Pin"}
      >
        <Star size={11} weight={s.pinned ? "fill" : "regular"} />
      </button>
      {editing ? (
        <div className="flex-1 flex items-center gap-1 bg-neutral-900 border border-yellow-400/40 rounded px-1.5 py-1">
          <input
            data-testid={`rename-input-${s.id}`}
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") { setEditing(false); setDraft(s.title); } }}
            className="flex-1 bg-transparent text-xs text-neutral-100 outline-none font-mono"
            maxLength={120}
          />
          <button data-testid={`rename-commit-${s.id}`} onClick={commit} className="text-yellow-400 hover:text-yellow-300">
            <Check size={12} weight="bold" />
          </button>
        </div>
      ) : (
        <button
          data-testid={`session-${s.id}`}
          onClick={() => onSelect(s)}
          className={`flex-1 text-left text-xs px-2 py-1.5 rounded transition-colors truncate min-w-0 ${
            current === s.id
              ? "bg-yellow-400/10 text-yellow-300 border border-yellow-400/30"
              : "text-neutral-400 hover:bg-neutral-900 hover:text-neutral-200 border border-transparent"
          }`}
        >
          <span className="truncate block">{s.title}</span>
        </button>
      )}
      {!editing && (
        <div className="absolute right-1 top-1/2 -translate-y-1/2 flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity bg-neutral-950/80 backdrop-blur-sm rounded px-0.5">
          <button
            data-testid={`edit-session-${s.id}`}
            onClick={(e) => { e.stopPropagation(); setDraft(s.title); setEditing(true); }}
            className="w-5 h-5 rounded hover:bg-neutral-800 text-neutral-400 hover:text-yellow-400 flex items-center justify-center"
            title="Rename"
          >
            <PencilSimple size={10} />
          </button>
          <button
            data-testid={`delete-session-${s.id}`}
            onClick={(e) => { e.stopPropagation(); onDelete(s); }}
            className="w-5 h-5 rounded hover:bg-red-500/20 text-red-400 flex items-center justify-center"
            title="Delete"
          >
            <Trash size={10} />
          </button>
        </div>
      )}
    </div>
  );
}

function Sidebar({
  memories, justSavedIds, onCreate, onSelect, onDelete, activeCategory, setActiveCategory,
  sessions, currentSessionId, onSelectSession, onDeleteSession, onNewChat,
  onRenameSession, onTogglePinSession,
}) {
  const [adding, setAdding] = useState(false);

  const grouped = useMemo(() => {
    const g = {};
    for (const c of CATEGORIES) g[c.id] = [];
    for (const m of memories) (g[m.category] = g[m.category] || []).push(m);
    return g;
  }, [memories]);

  const visible = activeCategory ? memories.filter((m) => m.category === activeCategory) : memories;

  return (
    <aside className="w-72 border-r border-neutral-800 bg-neutral-950 h-[calc(100vh-3.5rem)] overflow-y-auto hidden md:flex flex-col shrink-0">
      <div className="p-4 border-b border-neutral-800">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Brain weight="duotone" className="text-yellow-400" size={18} />
            <h2 className="text-sm font-semibold tracking-tight">Project Memory</h2>
          </div>
          <button
            data-testid="toggle-add-memory-button"
            onClick={() => setAdding((v) => !v)}
            className="w-7 h-7 rounded border border-neutral-800 hover:border-yellow-400 hover:text-yellow-400 text-neutral-400 flex items-center justify-center transition-colors"
            title="Add memory"
          >
            {adding ? <X size={14} /> : <Plus size={14} weight="bold" />}
          </button>
        </div>
        <div className="text-[10px] font-mono uppercase tracking-[0.15em] text-neutral-500">
          {memories.length} stored decision{memories.length === 1 ? "" : "s"}
        </div>
      </div>

      {adding && (
        <div className="p-3 border-b border-neutral-800">
          <AddMemoryForm onCreate={onCreate} onClose={() => setAdding(false)} />
        </div>
      )}

      {/* Category filter */}
      <div className="p-3 border-b border-neutral-800 flex flex-wrap gap-1.5">
        <button
          data-testid="filter-all-button"
          onClick={() => setActiveCategory(null)}
          className={`text-[10px] font-mono uppercase tracking-[0.1em] px-2 py-1 rounded border transition-colors ${
            !activeCategory ? "bg-yellow-400 text-black border-yellow-400" : "border-neutral-800 text-neutral-400 hover:border-neutral-700"
          }`}
        >
          all · {memories.length}
        </button>
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            data-testid={`filter-${c.id}-button`}
            onClick={() => setActiveCategory(activeCategory === c.id ? null : c.id)}
            className="text-[10px] font-mono uppercase tracking-[0.1em] px-2 py-1 rounded border transition-colors"
            style={
              activeCategory === c.id
                ? { background: c.color, color: "#000", borderColor: c.color }
                : { borderColor: c.border, color: c.color, background: c.bg }
            }
          >
            {c.label.toLowerCase()} · {grouped[c.id].length}
          </button>
        ))}
      </div>

      {/* List */}
      <div className="flex-1 p-3 space-y-2 overflow-y-auto" data-testid="memory-list">
        {visible.length === 0 && (
          <div className="text-xs text-neutral-600 font-mono text-center pt-8">
            No memories yet.<br />Start chatting — Memocode auto-saves decisions.
          </div>
        )}
        {visible.map((m) => (
          <div key={m.id} className="relative group">
            <MemoryChip mem={m} onClick={onSelect} justSaved={justSavedIds.includes(m.id)} />
            <button
              data-testid={`delete-memory-${m.id}`}
              onClick={(e) => { e.stopPropagation(); onDelete(m); }}
              className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity w-6 h-6 rounded hover:bg-red-500/20 text-red-400 flex items-center justify-center"
              title="Delete"
            >
              <Trash size={12} />
            </button>
          </div>
        ))}
      </div>

      {/* Chat history */}
      <div className="border-t border-neutral-800 p-4 shrink-0">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <ChatCircleDots weight="duotone" className="text-yellow-400" size={16} />
            <h3 className="text-xs font-semibold tracking-tight">Chat History</h3>
          </div>
          <button
            data-testid="sidebar-new-chat-button"
            onClick={onNewChat}
            className="text-[10px] font-mono uppercase tracking-[0.1em] text-yellow-400 hover:text-yellow-300"
            title="New chat"
          >
            + new
          </button>
        </div>
        <div className="space-y-1 max-h-56 overflow-y-auto" data-testid="chat-history-list">
          {sessions.length === 0 && (
            <div className="text-[11px] text-neutral-600 font-mono py-2">No past chats yet.</div>
          )}
          {sessions.map((s) => (
            <SessionRow
              key={s.id}
              s={s}
              current={currentSessionId}
              onSelect={onSelectSession}
              onDelete={onDeleteSession}
              onRename={onRenameSession}
              onTogglePin={onTogglePinSession}
            />
          ))}
        </div>
      </div>
    </aside>
  );
}

const CodeBlock = ({ inline, className, children }) => {
  const match = /language-(\w+)/.exec(className || "");
  if (inline) {
    return <code className="px-1.5 py-0.5 rounded bg-neutral-800 text-yellow-300 text-[0.85em] font-mono">{children}</code>;
  }
  return (
    <div className="my-3 rounded-md overflow-hidden border border-neutral-800">
      <div className="flex items-center justify-between px-3 py-1.5 bg-neutral-900 border-b border-neutral-800">
        <span className="text-[10px] font-mono uppercase tracking-[0.15em] text-neutral-500">{match ? match[1] : "code"}</span>
      </div>
      <SyntaxHighlighter
        style={vscDarkPlus}
        language={match ? match[1] : "text"}
        PreTag="div"
        customStyle={SYNTAX_CUSTOM_STYLE}
      >
        {String(children).replace(/\n$/, "")}
      </SyntaxHighlighter>
    </div>
  );
};

function MessageBubble({ msg, allMemories, onWhy }) {
  const used = msg.used_memory_ids?.map((id) => allMemories.find((m) => m.id === id)).filter(Boolean) || [];
  const saved = msg.saved_memory_ids?.map((id) => allMemories.find((m) => m.id === id)).filter(Boolean) || [];

  if (msg.role === "user") {
    return (
      <div className="flex justify-end" data-testid={`message-${msg.id}`}>
        <div className="max-w-[80%] bg-neutral-900 border border-neutral-800 rounded-lg px-4 py-3 text-neutral-100 text-sm leading-relaxed whitespace-pre-wrap">
          {msg.content}
          {saved.length > 0 && (
            <div className="mt-2 pt-2 border-t border-neutral-800 flex flex-wrap gap-1">
              <span className="text-[10px] font-mono uppercase tracking-[0.1em] text-yellow-400/80">auto-saved →</span>
              {saved.map((m) => (
                <span key={m.id} className="text-[10px] font-mono px-1.5 py-0.5 rounded border" style={{ color: catMeta(m.category).color, borderColor: catMeta(m.category).border }}>
                  {m.key}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex gap-3" data-testid={`message-${msg.id}`}>
      <div className="w-8 h-8 rounded-md bg-yellow-400 flex items-center justify-center shrink-0">
        <Terminal weight="bold" className="text-black" size={16} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-xs font-semibold text-neutral-200">Memocode</span>
          {used.length > 0 && (
            <button
              data-testid={`why-button-${msg.id}`}
              onClick={() => onWhy(used)}
              className="text-[10px] font-mono uppercase tracking-[0.1em] text-yellow-400/80 hover:text-yellow-300 flex items-center gap-1 border border-yellow-400/30 hover:border-yellow-400/60 bg-yellow-400/5 rounded px-1.5 py-0.5 transition-colors"
            >
              <Question size={11} weight="bold" /> why · {used.length}
            </button>
          )}
        </div>
        <div className="prose prose-invert prose-sm max-w-none text-neutral-300 leading-relaxed">
          <ReactMarkdown components={MD_COMPONENTS}>{msg.content || ""}</ReactMarkdown>
          {msg.streaming && (
            <span className="inline-block w-2 h-4 align-text-bottom bg-yellow-400 animate-pulse ml-0.5" />
          )}
        </div>
      </div>
    </div>
  );
}

function MemoryDetailPanel({ open, memories, onClose }) {
  if (!open) return null;
  return (
    <div
      data-testid="memory-detail-panel"
      className="w-80 border-l border-neutral-800 bg-neutral-900 absolute right-0 top-0 h-full shadow-2xl z-40 flex flex-col"
      style={{ animation: "slideIn 220ms ease-out" }}
    >
      <div className="flex items-center justify-between p-4 border-b border-neutral-800">
        <div className="flex items-center gap-2">
          <Question weight="duotone" className="text-yellow-400" size={18} />
          <h3 className="text-sm font-semibold">Why this answer?</h3>
        </div>
        <button data-testid="close-detail-panel-button" onClick={onClose} className="text-neutral-400 hover:text-neutral-100">
          <X size={16} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        <p className="text-xs text-neutral-500 font-mono leading-relaxed">
          Memocode retrieved these {memories.length} memories from your project before answering:
        </p>
        {memories.map((m) => {
          const meta = catMeta(m.category);
          return (
            <div key={m.id} className="p-3 rounded-md border" style={{ borderColor: meta.border, background: meta.bg }}>
              <div className="text-[10px] font-mono uppercase tracking-[0.1em] mb-1" style={{ color: meta.color }}>{meta.label}</div>
              <div className="text-sm font-medium text-neutral-100 mb-1">{m.key}</div>
              <div className="text-xs text-neutral-400">{m.value}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function Workspace() {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [memories, setMemories] = useState([]);
  const [messages, setMessages] = useState([]);
  const [sessionId, setSessionId] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [input, setInput] = useState("");
  const [thinking, setThinking] = useState(false);
  const [justSavedIds, setJustSavedIds] = useState([]);
  const [activeCategory, setActiveCategory] = useState(null);
  const [detail, setDetail] = useState({ open: false, memories: [] });
  const scrollRef = useRef(null);

  const loadMemories = useCallback(async () => {
    const { data } = await api.get("/memories");
    setMemories(data);
  }, []);

  const loadSessions = useCallback(async () => {
    const { data } = await api.get("/chat/sessions");
    setSessions(data);
  }, []);

  useEffect(() => { loadMemories(); loadSessions(); }, [loadMemories, loadSessions]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, thinking]);

  const handleSend = async (e) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || thinking) return;
    setInput("");
    setThinking(true);
    const tempUserId = `temp-u-${Date.now()}`;
    const tempAsstId = `temp-a-${Date.now()}`;
    // Optimistic user bubble
    setMessages((m) => [...m, { id: tempUserId, role: "user", content: text, used_memory_ids: [], saved_memory_ids: [] }]);

    try {
      const token = localStorage.getItem("memocoder_token");
      const res = await fetch(`${API_BASE}/chat/stream?token=${encodeURIComponent(token || "")}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ message: text, session_id: sessionId }),
      });
      if (!res.ok || !res.body) throw new Error(`stream failed: ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let asstStreamed = "";
      let usedMemoryIds = [];

      const handleEvent = (event, dataStr) => {
        let data;
        try { data = JSON.parse(dataStr); } catch { return; }
        if (event === "start") {
          setSessionId(data.session_id);
          usedMemoryIds = (data.used_memories || []).map((m) => m.id);
          setMessages((m) => {
            const without = m.filter((x) => x.id !== tempUserId);
            return [
              ...without,
              data.user_message,
              { id: tempAsstId, role: "assistant", content: "", used_memory_ids: usedMemoryIds, saved_memory_ids: [], streaming: true },
            ];
          });
          if ((data.saved_memories || []).length > 0) {
            loadMemories();
            const ids = data.saved_memories.map((x) => x.id);
            setJustSavedIds(ids);
            setTimeout(() => setJustSavedIds([]), 2400);
            toast.success(`Saved ${ids.length} new memor${ids.length === 1 ? "y" : "ies"}`);
          }
        } else if (event === "token") {
          asstStreamed += data.delta || "";
          setMessages((m) => m.map((x) => (x.id === tempAsstId ? { ...x, content: asstStreamed } : x)));
        } else if (event === "done") {
          setMessages((m) => m.map((x) => (x.id === tempAsstId ? { ...data.assistant_message, streaming: false } : x)));
        } else if (event === "error") {
          toast.error(data.detail || "Stream error");
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const raw = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const lines = raw.split("\n");
          let event = "message";
          let dataStr = "";
          for (const l of lines) {
            if (l.startsWith("event:")) event = l.slice(6).trim();
            else if (l.startsWith("data:")) dataStr += l.slice(5).trim();
          }
          if (dataStr) handleEvent(event, dataStr);
        }
      }
      await loadSessions();
    } catch (err) {
      toast.error(err?.message || "Chat failed");
      setMessages((m) => m.filter((x) => x.id !== tempUserId && x.id !== tempAsstId));
    } finally {
      setThinking(false);
    }
  };

  const handleCreateMemory = async (form) => {
    await api.post("/memories", form);
    await loadMemories();
    toast.success("Memory saved");
  };

  const handleDelete = async (mem) => {
    await api.delete(`/memories/${mem.id}`);
    await loadMemories();
    toast.success("Memory removed");
  };

  const newChat = () => {
    setSessionId(null);
    setMessages([]);
  };

  const handleSelectSession = async (s) => {
    setSessionId(s.id);
    try {
      const { data } = await api.get(`/chat/sessions/${s.id}/messages`);
      setMessages(data);
    } catch (err) {
      toast.error("Failed to load chat");
    }
  };

  const handleDeleteSession = async (s) => {
    await api.delete(`/chat/sessions/${s.id}`);
    await loadSessions();
    if (sessionId === s.id) newChat();
    toast.success("Chat removed");
  };

  const handleRenameSession = async (s, title) => {
    try {
      await api.patch(`/chat/sessions/${s.id}`, { title });
      await loadSessions();
    } catch (err) {
      toast.error("Rename failed");
    }
  };

  const handleTogglePinSession = async (s) => {
    try {
      await api.patch(`/chat/sessions/${s.id}`, { pinned: !s.pinned });
      await loadSessions();
    } catch (err) {
      toast.error("Pin failed");
    }
  };

  const quickPrompts = [
    "Create a login system",
    "Generate a React dashboard layout",
    "Why are we using JWT?",
    "Fix MongoDB connection error",
  ];

  return (
    <div className="h-screen flex flex-col bg-neutral-950 text-neutral-100 overflow-hidden">
      {/* Header */}
      <header className="h-14 border-b border-neutral-800 flex items-center px-6 justify-between bg-neutral-950/80 backdrop-blur-md sticky top-0 z-50 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-md bg-yellow-400 flex items-center justify-center">
            <Terminal weight="bold" className="text-black" size={18} />
          </div>
          <div className="flex flex-col leading-tight">
            <span className="text-sm font-semibold tracking-tight">Memocode</span>
            <span className="text-[10px] font-mono tracking-[0.15em] uppercase text-neutral-500">persistent ai software engineer</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <button
            data-testid="new-chat-button"
            onClick={newChat}
            className="text-xs font-mono uppercase tracking-[0.1em] text-neutral-400 hover:text-yellow-400 border border-neutral-800 hover:border-yellow-400/60 rounded px-3 py-1.5 transition-colors flex items-center gap-1.5"
          >
            <ArrowClockwise size={12} weight="bold" /> new chat
          </button>
          <div className="text-xs font-mono text-neutral-400" data-testid="user-email-display">{user?.email}</div>
          <button
            data-testid="logout-button"
            onClick={() => { logout(); nav("/login"); }}
            className="text-neutral-400 hover:text-yellow-400 transition-colors"
            title="Sign out"
          >
            <SignOut size={18} />
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0 relative">
        <Sidebar
          memories={memories}
          justSavedIds={justSavedIds}
          onCreate={handleCreateMemory}
          onSelect={(m) => setDetail({ open: true, memories: [m] })}
          onDelete={handleDelete}
          activeCategory={activeCategory}
          setActiveCategory={setActiveCategory}
          sessions={sessions}
          currentSessionId={sessionId}
          onSelectSession={handleSelectSession}
          onDeleteSession={handleDeleteSession}
          onRenameSession={handleRenameSession}
          onTogglePinSession={handleTogglePinSession}
          onNewChat={newChat}
        />

        {/* Main */}
        <main className="flex-1 flex flex-col h-[calc(100vh-3.5rem)] bg-neutral-950 relative min-w-0">
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-6 space-y-6" data-testid="chat-history">
            {messages.length === 0 && (
              <div className="max-w-2xl mx-auto pt-16 space-y-8">
                <div>
                  <p className="text-xs font-mono uppercase tracking-[0.2em] text-yellow-400 mb-2">// session ready</p>
                  <h1 className="text-4xl font-semibold tracking-tight text-neutral-100">
                    What are we building today, <span className="text-yellow-400">{user?.name?.split(" ")[0] || "engineer"}</span>?
                  </h1>
                  <p className="text-neutral-400 mt-3 text-base leading-relaxed">
                    Memocode will retrieve relevant decisions from your stored memory before answering, and auto-save new architecture choices, bug fixes, and feature requests as you chat.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {quickPrompts.map((p) => (
                    <button
                      key={p}
                      data-testid={`quick-prompt-${p.replace(/\s+/g, "-").toLowerCase()}`}
                      onClick={() => setInput(p)}
                      className="text-left text-sm text-neutral-300 bg-neutral-900/50 hover:bg-neutral-900 border border-neutral-800 hover:border-yellow-400/40 transition-colors rounded-md px-4 py-3 flex items-center gap-2 group"
                    >
                      <ChatCircleDots size={14} className="text-yellow-400/70 group-hover:text-yellow-400" />
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m) => (
              <MessageBubble key={m.id} msg={m} allMemories={memories} onWhy={(used) => setDetail({ open: true, memories: used })} />
            ))}
            {thinking && (
              <div className="flex gap-3" data-testid="thinking-indicator">
                <div className="w-8 h-8 rounded-md bg-yellow-400 flex items-center justify-center shrink-0">
                  <Terminal weight="bold" className="text-black" size={16} />
                </div>
                <div className="flex items-center gap-2 text-xs font-mono text-neutral-500">
                  <CircleNotch size={14} className="animate-spin text-yellow-400" />
                  retrieving memory · reasoning…
                </div>
              </div>
            )}
          </div>

          {/* Input */}
          <form onSubmit={handleSend} className="p-4 border-t border-neutral-800 bg-neutral-950/90 backdrop-blur shrink-0" data-testid="chat-form">
            <div className="max-w-3xl mx-auto flex items-end gap-2">
              <textarea
                data-testid="chat-message-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
                rows={1}
                placeholder="Ask anything — decisions are remembered across sessions…"
                className="flex-1 bg-neutral-900 border border-neutral-800 rounded-md px-4 py-3 text-sm text-neutral-100 placeholder:text-neutral-600 focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400/30 outline-none resize-none font-mono"
                style={{ minHeight: 48, maxHeight: 200 }}
              />
              <button
                type="submit"
                disabled={thinking || !input.trim()}
                data-testid="send-chat-button"
                className="bg-yellow-400 hover:bg-yellow-500 disabled:opacity-40 disabled:cursor-not-allowed text-black h-12 px-4 rounded-md flex items-center gap-2 font-semibold text-sm transition-colors"
              >
                <PaperPlaneTilt weight="bold" size={16} />
                send
              </button>
            </div>
          </form>
        </main>

        <MemoryDetailPanel
          open={detail.open}
          memories={detail.memories}
          onClose={() => setDetail({ open: false, memories: [] })}
        />
      </div>
    </div>
  );
}
