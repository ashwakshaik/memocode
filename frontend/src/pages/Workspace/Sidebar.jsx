import { useMemo, useState } from "react";
import { Brain, Plus, X, Trash, ChatCircleDots } from "@phosphor-icons/react";
import { CATEGORIES } from "../../lib/categories";
import { MemoryChip } from "./MemoryChip";
import { AddMemoryForm } from "./AddMemoryForm";
import { SessionRow } from "./SessionRow";

export function Sidebar({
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
