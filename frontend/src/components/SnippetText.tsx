import { parseSnippet } from "../lib/snippet";

interface SnippetTextProps {
  text: string;
  className?: string;
}

/** Renders a search snippet with highlighted query matches. */
export function SnippetText({ text, className = "" }: SnippetTextProps) {
  const parts = parseSnippet(text);
  return (
    <p className={className}>
      {parts.map((part, index) =>
        part.highlight ? (
          <mark
            key={index}
            className="rounded-[3px] bg-accent-soft px-0.5 font-medium text-ink"
          >
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </p>
  );
}
