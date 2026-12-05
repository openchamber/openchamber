const collectCommandSegments = (command: string): Set<string> => {
  const segments = new Set<string>();
  for (const line of command.split('\n')) {
    segments.add(line);
    const trimmedLine = line.trim();
    if (trimmedLine) segments.add(trimmedLine);

    let start = 0;
    let quote: "'" | '"' | null = null;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quote) {
        if (quote === '"' && ch === '\\' && i + 1 < line.length) {
          i += 1;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === "'" || ch === '"') {
        quote = ch;
        continue;
      }
      const next = line[i + 1];
      const isDoubleOp = (ch === '&' && next === '&') || (ch === '|' && (next === '|' || next === '&'));
      const isSingleOp = ch === '|' || ch === ';';
      if (isDoubleOp || isSingleOp) {
        const piece = line.slice(start, i).trim();
        if (piece) segments.add(piece);
        if (isDoubleOp) i += 1;
        start = i + 1;
      }
    }
    const tail = line.slice(start).trim();
    if (tail) segments.add(tail);
  }
  return segments;
};

export const getVisiblePermissionPatterns = (patterns: string[], renderedCommand: string): string[] => {
  if (!renderedCommand) return patterns;
  const rendered = collectCommandSegments(renderedCommand);
  return patterns.filter((pattern) => !rendered.has(pattern));
};
