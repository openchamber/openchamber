const MIX = /color-mix\(in srgb,\s*(#[\da-f]{6})[\da-f]*\s+(\d+)%,\s*(#[\da-f]{6})[\da-f]*(?:\s+\d+%)?\)/gi;
const VARIABLE = /var\(--([\w-]+)\s*(?:,\s*((?:[^()]|\((?:[^()]|\([^()]*\))*\))*))?\)/g;

function mixedColor(color: string, percent: number, rest: string) {
  const channels = [1, 3, 5].map((offset) => {
    const from = Number.parseInt(rest.slice(offset, offset + 2), 16);
    const to = Number.parseInt(color.slice(offset, offset + 2), 16);
    return Math.round(from + (to - from) * percent / 100).toString(16).padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

export function resolveSvgVariables(svg: string) {
  const styles = svg.slice(0, svg.lastIndexOf("</style>"));
  const values = new Map(Array.from(styles.matchAll(/--([\w-]+):\s*([^;"]+)/g), ([, name, value]) => [name, value] as const));
  let resolved = svg;
  for (let depth = 0; depth < 10 && resolved.includes("var(--"); depth += 1) {
    resolved = resolved
      .replace(VARIABLE, (whole, name: string, otherwise?: string) => values.get(name) ?? otherwise ?? whole)
      .replace(MIX, (_mix, color: string, percent: string, rest: string) => mixedColor(color, Number(percent), rest));
  }
  return resolved;
}
