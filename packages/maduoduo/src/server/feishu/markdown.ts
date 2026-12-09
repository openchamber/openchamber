const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const HR = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const FENCE = /^\s{0,3}(```|~~~)/;

const convertLine = (line: string): string => {
  const heading = line.match(HEADING);
  if (heading) {
    return `**${heading[1]}**`;
  }
  if (HR.test(line)) {
    return '────────';
  }
  const quote = line.match(QUOTE);
  if (quote) {
    return `▎${quote[1]}`;
  }
  const bullet = line.match(BULLET);
  if (bullet) {
    return `${bullet[1]}• ${bullet[2]}`;
  }
  return line;
};

export const toLarkMarkdown = (value: unknown): string => {
  const text = typeof value === 'string' ? value : String(value ?? '');
  if (!text) {
    return '';
  }

  let inFence = false;
  return text
    .split('\n')
    .map((line) => {
      if (FENCE.test(line)) {
        inFence = !inFence;
        return line;
      }
      if (inFence) {
        return line;
      }
      return convertLine(line);
    })
    .join('\n');
};
