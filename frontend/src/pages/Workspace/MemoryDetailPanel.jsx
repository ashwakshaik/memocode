import { Question, X } from "@phosphor-icons/react";
import { catMeta } from "../../lib/categories";

export function MemoryDetailPanel({ open, memories, onClose }) {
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
