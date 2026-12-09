import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const TRANSPARENT = "#00000000";

const read = (unit, scheme) =>
  JSON.parse(readFileSync(path.join(root, "units", unit, `react.${scheme}.layout.json`), "utf8"));

const UNITS = {
  button: (dump) => {
    const tokens = {};
    const byId = new Map(dump.nodes.map((node) => [node.testID, node]));
    for (const node of dump.nodes) {
      const match = /^(.*)-default$/.exec(node.testID);
      if (!match) continue;
      const v = match[1];
      tokens[`btn-${v}-bg`] = node.background ?? TRANSPARENT;
      tokens[`btn-${v}-bg-hover`] = node.states.hover.background ?? TRANSPARENT;
      tokens[`btn-${v}-bg-active`] = node.states.active.background ?? TRANSPARENT;
      tokens[`btn-${v}-fg`] = node.color;
      tokens[`btn-${v}-border`] = node.border?.color ?? TRANSPARENT;
    }
    const pressed = byId.get("chip-pressed");
    if (pressed) {
      tokens["btn-chip-bg-pressed"] = pressed.background ?? TRANSPARENT;
      tokens["btn-chip-fg-pressed"] = pressed.color;
    }
    return tokens;
  },
};

const STATIC = JSON.parse(readFileSync(path.join(root, "theme", "transcript.tokens.json"), "utf8"));

const appearance = (scheme) => {
  const first = read(Object.keys(UNITS)[0], scheme);
  const tokens = { background: first.root.background, foreground: first.root.color, ...STATIC[scheme] };
  for (const [unit, reader] of Object.entries(UNITS)) Object.assign(tokens, reader(read(unit, scheme)));
  return tokens;
};

const theme = { cssVars: { light: appearance("light"), dark: appearance("dark") } };
const file = path.join(root, "theme", "openchamber.theme.json");
writeFileSync(file, `${JSON.stringify(theme, null, 2)}\n`);
console.log(`wrote ${path.relative(process.cwd(), file)}: ${Object.keys(theme.cssVars.light).length} tokens`);
