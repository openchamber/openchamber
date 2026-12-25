const PAGE = 0.1;
const FREE_STEP = 0.01;
const MOST_DECIMALS = 10;

function decimals(value: number): number {
  let digits = 0;
  for (let at = Math.abs(value); digits < MOST_DECIMALS && Math.abs(at - Math.round(at)) > 1e-9 * Math.max(at, 1); at *= 10) digits++;
  return digits;
}

export type Steps = ReturnType<typeof steps>;

export function steps(low: number, high: number, by: number) {
  const min = Number.isFinite(low) ? low : 0;
  const max = Number.isFinite(high) && high >= min ? high : min;
  const step = Number.isFinite(by) && by > 0 ? by : 0;
  const digits = Math.max(decimals(step), decimals(min));
  const clamp = (value: number) => Number.isNaN(value) ? min : Math.min(max, Math.max(min, value));
  const snap = (given: number): number => {
    const value = clamp(given);
    if (step === 0) return value;
    const below = min + Math.floor((value - min) / step) * step;
    const above = Math.min(below + step, max);
    return clamp(Number((value - below < above - value ? below : above).toFixed(digits)));
  };
  const fraction = (value: number) => max > min ? (clamp(value) - min) / (max - min) : 0;
  const at = (share: number) => clamp(min + (max - min) * Math.min(1, Math.max(0, share)));
  const move = (value: number, direction: 1 | -1): number => {
    const from = clamp(value);
    if (step === 0) return clamp(from + direction * (max - min) * FREE_STEP);
    const grid = snap(from);
    const ahead = (grid - from) * direction > step * 1e-9;
    return ahead ? grid : snap(from + direction * step);
  };
  const page = (value: number, direction: 1 | -1): number => {
    const next = snap(at(fraction(value) + direction * PAGE));
    return next === snap(value) ? move(value, direction) : next;
  };
  const format = (value: number) => String(Number(value.toFixed(step === 0 ? MOST_DECIMALS : digits)) + 0);
  return { min, max, clamp, snap, fraction, at, move, page, format };
}
