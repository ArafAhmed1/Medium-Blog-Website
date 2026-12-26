export interface SnippetPart {
  text: string;
  highlight: boolean;
}

/**
 * Splits a `ts_headline` snippet on its «…» highlight delimiters. The markers
 * are stripped from the output; surrounding text is preserved verbatim.
 */
export function parseSnippet(snippet: string): SnippetPart[] {
  const parts: SnippetPart[] = [];
  const pattern = /«([^»]*)»/g;
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(snippet)) !== null) {
    if (match.index > cursor) {
      parts.push({ text: snippet.slice(cursor, match.index), highlight: false });
    }
    const highlighted = match[1] ?? "";
    if (highlighted) parts.push({ text: highlighted, highlight: true });
    cursor = match.index + match[0].length;
  }
  if (cursor < snippet.length) {
    parts.push({ text: snippet.slice(cursor), highlight: false });
  }
  return parts;
}
