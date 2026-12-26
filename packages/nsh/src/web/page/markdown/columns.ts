const MIN_COLUMN = 120;
const WIDE_COLUMN = 280;

export function fitColumns(natural: readonly number[], available: number, wrap: boolean): number[] {
  const widths = natural.map((width) => Math.min(Math.max(MIN_COLUMN, available || 320), width));
  if (!wrap || available <= 0) return widths;
  let open = widths.map((_, index) => index);
  let remaining = available;
  while (open.length) {
    const share = remaining / open.length;
    const fitting = open.filter((index) => widths[index]! <= share);
    if (!fitting.length) {
      const width = share < MIN_COLUMN ? WIDE_COLUMN : Math.floor(share);
      for (const index of open) widths[index] = Math.max(Math.min(MIN_COLUMN, natural[index]!), Math.min(natural[index]!, width));
      break;
    }
    for (const index of fitting) remaining -= widths[index]!;
    open = open.filter((index) => widths[index]! > share);
  }
  return widths;
}

export function fillColumns(widths: readonly number[], available: number): number[] {
  const sum = widths.reduce((all, width) => all + width, 0);
  return sum > 0 && sum < available ? widths.map((width) => width * available / sum) : [...widths];
}

export const headingWidth = (full: number, word: number): number => Math.ceil(Math.max(Math.min(full, MIN_COLUMN), word)) + 1;
