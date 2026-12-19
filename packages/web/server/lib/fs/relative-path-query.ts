const SEGMENT = /[\\*?[\]:]/;

const isSegment = (segment: string) => segment.length > 0 && segment !== '.' && segment !== '..' && !SEGMENT.test(segment);

export const parseFileNameQuery = (value: string): string | null => {
  if (!value.trim() || value.length > 255) return null;
  if (/^(?:[\\/]|[A-Za-z]:)/.test(value)) return null;
  return value.split('/').every(isSegment) ? value : null;
};
