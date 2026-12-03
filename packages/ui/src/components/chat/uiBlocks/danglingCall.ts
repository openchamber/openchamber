export const DANGLING_CALL_ERROR = 'A call is missing its closing parenthesis: while a ( stays open, the lines under it are read as more of its arguments, so add the matching ) where the call ends, as in root = Stack([note])';

const COMPLETED = /[\]})"'\w$]/;
const STATEMENT_START = /^[ \t]*[A-Za-z_$][\w$]*[ \t]*=(?!=)/;

type Frame = { kind: 'call' | 'group' | '[' | '{'; site?: number };

function opensCall(source: string, index: number): boolean {
  let before = index - 1;
  while (before >= 0 && (source[before] === ' ' || source[before] === '\t')) before -= 1;
  return before >= 0 && /[\w$]/.test(source[before]);
}

function strandsContinuation(source: string, site: number): boolean {
  const lineEnd = source.indexOf('\n', site);
  if (lineEnd === -1) return false;
  for (const line of source.slice(lineEnd + 1).split('\n')) {
    const code = line.trim();
    if (!code || code.startsWith('#') || code.startsWith('//')) continue;
    return !STATEMENT_START.test(line);
  }
  return false;
}

// external: https://github.com/thesysdev/openui/tree/main/packages/lang-core Tokens carry no positions, so open-call sites come from a character scan that walks like the tokenizer: comments and strings are passed over whole.
export function closeDanglingCalls(source: string): string | null {
  const frames: Frame[] = [];
  let lastCode = '';
  let lineComment: number | null = null;
  let eofComment: number | null = null;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === '#' || source.startsWith('//', index)) {
      if (lineComment === null) lineComment = index;
      const lineEnd = source.indexOf('\n', index);
      if (lineEnd === -1) {
        eofComment = index;
        break;
      }
      index = lineEnd - 1;
    } else if (char === '"' || char === "'") {
      let close = index + 1;
      while (close < source.length && source[close] !== char) close += source[close] === '\\' ? 2 : 1;
      if (close >= source.length) return null;
      index = close;
      lastCode = char;
    } else if (char === '(') {
      frames.push({ kind: opensCall(source, index) ? 'call' : 'group' });
      lastCode = char;
    } else if (char === '[' || char === '{') {
      frames.push({ kind: char });
      lastCode = char;
    } else if (')]}'.includes(char)) {
      const kind = frames.pop()?.kind;
      const matches = char === ')' ? kind === 'call' || kind === 'group' : kind === (char === ']' ? '[' : '{');
      if (!matches) return null;
      lastCode = char;
    } else if (char === '\n') {
      const frame = frames.at(-1);
      if (frame && frame.kind === 'call' && frame.site === undefined && COMPLETED.test(lastCode)) {
        frame.site = lineComment ?? index;
      }
      lineComment = null;
    } else if (!/\s/.test(char)) {
      lastCode = char;
    }
  }
  if (!frames.length || frames.some((frame) => frame.kind !== 'call')) return null;
  const inserts: number[] = [];
  for (const [position, frame] of frames.entries()) {
    if (frame.site !== undefined) inserts.push(frame.site);
    else if (position === frames.length - 1 && COMPLETED.test(lastCode)) inserts.push(eofComment ?? source.length);
    else return null;
  }
  if (inserts.some((site) => strandsContinuation(source, site))) return null;
  const sorted = [...new Set(inserts)]
    .map((site) => (source[site - 1] === '\r' ? site - 1 : site))
    .sort((a, b) => a - b);
  let repaired = '';
  let at = 0;
  for (const site of sorted) {
    repaired += `${source.slice(at, site)})`;
    at = site;
  }
  return repaired + source.slice(at);
}
