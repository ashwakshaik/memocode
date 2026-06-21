import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { vscDarkPlus } from "react-syntax-highlighter/dist/esm/styles/prism";

const SYNTAX_CUSTOM_STYLE = { margin: 0, padding: "1rem", background: "#0a0a0a", fontSize: 13 };

export const CodeBlock = ({ inline, className, children }) => {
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

export const MD_COMPONENTS = {
  code: (props) => <CodeBlock {...props} />,
  p: ({ children }) => <div className="my-2">{children}</div>,
};
