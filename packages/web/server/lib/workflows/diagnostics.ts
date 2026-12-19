const newline = /\r\n|[\r\n\u2028\u2029]/;

export const scriptDiagnostic = (message: string, source: string, offset: number) => {
  const index = Math.max(0, Math.min(source.length, offset));
  const before = source.slice(0, index).split(newline);
  const column = (before.at(-1)?.length ?? 0) + 1;
  const text = source.slice(index - column + 1).split(newline, 1)[0] ?? '';
  const start = Math.max(0, column - 121);
  const excerpt = `${start ? '…' : ''}${text.slice(start, start + 260).trim()}${text.length > start + 260 ? '…' : ''}`;
  return `${message} (line ${before.length}, column ${column})${excerpt ? `\n${before.length} | ${excerpt}` : ''}`;
};

export const locatedError = (message: string, source: string, originalStart: number, prefix: string) => {
  const frames = message.matchAll(/<program>:(\d+):(\d+)/g);
  const reason = message.split(/\n +at /, 1)[0]?.replace(/^(SyntaxError|Error): /, '')
    .replace(' Code must be plain JavaScript written as a program body.', '') ?? message;
  const code = prefix + source.slice(originalStart);
  const starts = [0];
  for (const match of code.matchAll(/\r\n|[\r\n\u2028\u2029]/g)) starts.push(match.index + match[0].length);
  for (const frame of frames) {
    const line = Number(frame[1]);
    const lineStart = starts[line - 1];
    if (lineStart === undefined) continue;
    const position = lineStart + Number(frame[2]) - 1;
    if (position < prefix.length) continue;
    return scriptDiagnostic(reason, source, originalStart + position - prefix.length);
  }
  return reason;
};
