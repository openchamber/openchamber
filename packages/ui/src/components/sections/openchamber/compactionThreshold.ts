const complement = (percent: number) => Number((100 - percent).toPrecision(12));

export const bufferToThreshold = (buffer: string | number | null): number | null => {
  const text = String(buffer);
  return text.endsWith('%') ? complement(Number.parseFloat(text)) : null;
};

export const thresholdToBuffer = (threshold: number): string => `${complement(threshold)}%`;

export const parseThreshold = (draft: string): number | null => {
  const text = draft.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const threshold = Number(text);
  return threshold >= 1 && threshold <= 99 ? threshold : null;
};
