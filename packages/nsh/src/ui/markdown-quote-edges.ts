const DEFINITION = /^ {0,3}\[[^\]]+\]:/;
const QUOTE_LINE = /^ {0,3}>/;

const drawsNothing = (line: string) => !line.trim() || DEFINITION.test(line);

export function startsWithQuote(markdown: string): boolean {
  for (let from = 0; from < markdown.length;) {
    const end = markdown.indexOf("\n", from);
    const line = markdown.slice(from, end < 0 ? undefined : end);
    if (!drawsNothing(line)) return QUOTE_LINE.test(line);
    if (end < 0) return false;
    from = end + 1;
  }
  return false;
}

export function mayEndWithQuote(markdown: string): boolean {
  let inBlock = false;
  for (let to = markdown.length; to > 0;) {
    const start = markdown.lastIndexOf("\n", to - 1) + 1;
    const line = markdown.slice(start, to);
    if (QUOTE_LINE.test(line)) return true;
    if (!drawsNothing(line)) inBlock = true;
    else if (inBlock && !line.trim()) return false;
    to = start - 1;
  }
  return false;
}
