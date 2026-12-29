const RECOMMENDED_LENGTH = 12_000;
const LEGACY_MARKER = '<!-- lead strands: set and closed with lead.brief strands -->';

export const briefDirection = (file: string) => {
  if (!file.includes(LEGACY_MARKER)) return file;
  let legacy = false;
  let status = false;
  return file.split(/\r?\n/).filter(line => {
    if (line.trim() === LEGACY_MARKER) {
      legacy = true;
      return false;
    }
    if (!legacy) return true;
    if (line.trim() === '## Strands') return false;
    if (/^\s*#{1,6}\s/.test(line)) {
      status = /^### [a-z0-9][a-z0-9-]{0,39}$/.test(line.trimEnd());
      if (!status) legacy = false;
    }
    return !status;
  }).join('\n');
};

type BriefFill = { length: number; limit: number; excess: number; warning?: string };

export const briefFill = (file: string): BriefFill => {
  let length = 0;
  for (const _character of file) length++;
  const excess = Math.max(0, length - RECOMMENDED_LENGTH);
  const fill = { length, limit: RECOMMENDED_LENGTH, excess };
  if (!excess) return fill;
  return { ...fill, warning: `Brief: ${length} characters, ${excess} over the recommended ${RECOMMENDED_LENGTH}. Keep work status on lead.board.` };
};
