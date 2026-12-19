const SPARK_BARS = "▁▂▃▄▅▆▇█";

export const sparkline = (values: readonly (number | null)[]): string => {
  const points = values.filter((value) => value !== null);
  if (points.length === 0) return "–";
  const min = Math.min(...points);
  const span = Math.max(...points) - min;
  const bar = (value: number) => SPARK_BARS.charAt(span > 0 ? Math.round(((value - min) / span) * (SPARK_BARS.length - 1)) : 3);
  return values.map((value) => (value === null ? " " : bar(value))).join("");
};
