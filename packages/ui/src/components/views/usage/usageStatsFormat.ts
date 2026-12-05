export type Formats = {
  integer: Intl.NumberFormat;
  compact: Intl.NumberFormat;
  decimal: Intl.NumberFormat;
  percent: Intl.NumberFormat;
  cost: Intl.NumberFormat;
  costCompact: Intl.NumberFormat;
  day: Intl.DateTimeFormat;
  milliseconds: Intl.NumberFormat;
  seconds: Intl.NumberFormat;
  wholeSeconds: Intl.NumberFormat;
  minutes: Intl.NumberFormat;
};

export const parseDay = (key: string): Date => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day));
};
