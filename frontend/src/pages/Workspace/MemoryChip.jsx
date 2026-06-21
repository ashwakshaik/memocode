import { catMeta } from "../../lib/categories";

export function MemoryChip({ mem, onClick, justSaved }) {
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
