import { useEffect, useRef, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import {
  Terminal, SignOut, PaperPlaneTilt, ArrowClockwise, CircleNotch, ChatCircleDots,
} from "@phosphor-icons/react";

import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";

import { Sidebar } from "./Sidebar";
import { MessageBubble } from "./MessageBubble";
import { MemoryDetailPanel } from "./MemoryDetailPanel";
import { useChatStream } from "./useChatStream";

const QUICK_PROMPTS = [
  "Create a login system",
  "Generate a React dashboard layout",
  "Why are we using JWT?",
  "Fix MongoDB connection error",
];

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

  const stream = useChatStream({ sessionId, setSessionId, setMessages, loadMemories, loadSessions, setJustSavedIds });

  const handleSend = async (e) => {
    e?.preventDefault();
    const text = input.trim();
    if (!text || thinking) return;
    setInput("");
    setThinking(true);
    try {
      await stream(text);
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

  const newChat = () => { setSessionId(null); setMessages([]); };

  const handleSelectSession = async (s) => {
    setSessionId(s.id);
    try {
      const { data } = await api.get(`/chat/sessions/${s.id}/messages`);
      setMessages(data);
    } catch {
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
    try { await api.patch(`/chat/sessions/${s.id}`, { title }); await loadSessions(); }
    catch { toast.error("Rename failed"); }
  };

  const handleTogglePinSession = async (s) => {
    try { await api.patch(`/chat/sessions/${s.id}`, { pinned: !s.pinned }); await loadSessions(); }
    catch { toast.error("Pin failed"); }
  };

  return (
    <div className="h-screen flex flex-col bg-neutral-950 text-neutral-100 overflow-hidden">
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
                  {QUICK_PROMPTS.map((p) => (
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
