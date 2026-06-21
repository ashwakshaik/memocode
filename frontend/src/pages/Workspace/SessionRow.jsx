import { useState } from "react";
import { Star, PencilSimple, Check, Trash } from "@phosphor-icons/react";

export function SessionRow({ s, current, onSelect, onDelete, onRename, onTogglePin }) {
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
