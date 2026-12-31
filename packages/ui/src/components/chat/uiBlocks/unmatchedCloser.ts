// external: https://github.com/thesysdev/openui/tree/main/packages/lang-core Tokens carry no positions, so delimiters are matched with a character scan that walks like the tokenizer: comments and strings are passed over whole.
const closes = (closer: string, opener: string | undefined): boolean => (
  (closer === ')' && opener === '(') || (closer === ']' && opener === '[') || (closer === '}' && opener === '{')
);

export function dropUnmatchedClosers(source: string): string | null {
  const dropped = new Set<number>();
  const open: string[] = [];
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === '#' || source.startsWith('//', index)) {
      const lineEnd = source.indexOf('\n', index);
      if (lineEnd === -1) break;
      index = lineEnd;
    } else if (char === '"' || char === "'") {
      let close = index + 1;
      while (close < source.length && source[close] !== char) close += source[close] === '\\' ? 2 : 1;
      if (close >= source.length) return null;
      index = close;
    } else if ('([{'.includes(char)) {
      open.push(char);
    } else if (')]}'.includes(char)) {
      if (closes(char, open.at(-1))) open.pop();
      else dropped.add(index);
    }
  }
  if (!dropped.size) return null;
  let repaired = '';
  for (let index = 0; index < source.length; index += 1) {
    repaired += dropped.has(index) ? ' ' : source[index];
  }
  return repaired;
}
