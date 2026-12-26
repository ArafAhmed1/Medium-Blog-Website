import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";

interface MarkdownProps {
  content: string;
  className?: string;
}

/**
 * Renders Markdown from the editor. Raw HTML is not enabled, so untrusted
 * story content cannot inject markup; GFM adds tables, task lists and
 * strikethrough, and fenced code is highlighted at render time.
 */
export function Markdown({ content, className = "" }: MarkdownProps) {
  return (
    <div className={`prose-inkwell ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }]]}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
