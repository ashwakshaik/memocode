import { Terminal, Question } from "@phosphor-icons/react";
import ReactMarkdown from "react-markdown";
import { catMeta } from "../../lib/categories";
import { MD_COMPONENTS } from "./CodeBlock";

export function MessageBubble({ msg, allMemories, onWhy }) {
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
