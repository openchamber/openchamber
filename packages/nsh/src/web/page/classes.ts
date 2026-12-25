const SIDES = { "": "tblr", x: "lr", y: "tb", t: "t", b: "b", l: "l", r: "r", s: "s", e: "e" };
const sidesOf = new Map(Object.entries(SIDES));
const FONT_SIZE = /^text-(\[(length:)?-?[\d.]|xs$|sm$|base$|lg$|\d?xl$)/;
const LENGTHS = /^(w|h|min-w|min-h|max-w|max-h|top|bottom|left|right|start|end|inset|inset-x|inset-y|z|opacity|leading|tracking|items|justify|self|content|overflow|overflow-x|overflow-y|cursor|shrink|grow|basis|order)-/;
const NAMED: readonly (readonly [RegExp, readonly string[]])[] = [
  [FONT_SIZE, ["size"]],
  [/^text-(left|center|right|start|end|justify)$/, ["align"]],
  [/^text-(wrap|nowrap|balance|pretty)$/, ["wrap"]],
  [/^text-/, ["color"]],
  [/^font-(thin|light|normal|medium|semibold|bold|black)$/, ["weight"]],
  [/^(flex|grid|hidden|block|inline|contents|inline-flex|inline-block)$/, ["display"]],
  [/^flex-(row|col)(-reverse)?$/, ["direction"]],
  [/^flex-(wrap|nowrap)/, ["flex-wrap"]],
  [/^flex-/, ["grow", "shrink", "basis"]],
  [/^(static|relative|absolute|fixed|sticky)$/, ["position"]],
  [/^size-/, ["w", "h"]],
  [/^rounded(-(\[|sm|md|lg|xl|2xl|3xl|full|none)|$)/, ["radius"]],
  [/^gap-x-/, ["gap-x"]],
  [/^gap-y-/, ["gap-y"]],
  [/^gap-/, ["gap-x", "gap-y"]],
  [/^shadow(-(2xs|xs|sm|md|lg|xl|2xl|none|inner|\[[^#])|$)/, ["shadow"]],
  [/^shadow-/, ["shadow color"]],
  [/^bg-(linear|gradient)/, ["image"]],
  [/^inset-ring(-(\d|\[[\d.])|$)/, ["inset-ring"]],
];

function sets(utility: string): readonly string[] {
  const space = /^-?([mp])([trblxyse]?)-/.exec(utility);
  if (space) return [...sidesOf.get(space[2]!)!].map((side) => space[1]! + side);
  for (const [pattern, names] of NAMED) if (pattern.test(utility)) return names;
  const line = /^(border|outline|ring|stroke)(?:-([trblxyse])(?=-|$))?(?:-(.+))?$/.exec(utility);
  if (line) {
    const what = !line[3] || /^(\d|\[(length:)?[\d.])/.test(line[3]) ? "width" : /^(solid|dashed|dotted|double|none|hidden)$/.test(line[3]) ? "style" : "color";
    if (/^(offset-|inset$|collapse$|separate$)/.test(line[3] ?? "")) return [utility.replace(/-[\d[].*$/, "")];
    return [...sidesOf.get(line[2] ?? "")!].map((side) => `${line[1]} ${what} ${side}`);
  }
  if (/^bg-(clip|origin|blend|no-repeat|repeat|center|cover|contain|top|bottom|left|right|fixed)/.test(utility)) return [utility];
  const paint = /^(bg|inset-ring|fill)-/.exec(utility);
  if (paint) return [`${paint[1]} color`];
  const length = LENGTHS.exec(utility.replace(/^-/, ""));
  return [length ? length[1]! : utility];
}

function variantEnd(name: string): number {
  let depth = 0;
  let end = 0;
  for (let i = 0; i < name.length; i++) {
    const char = name[i];
    if (char === "[" || char === "(") depth++;
    else if (char === "]" || char === ")") depth--;
    else if (char === ":" && depth === 0) end = i + 1;
  }
  return end;
}

const merged = new Map<string, string>();

export function classes(text: string): string {
  const known = merged.get(text);
  if (known !== undefined) return known;
  const taken = new Set<string>();
  const kept: string[] = [];
  for (const name of text.split(/\s+/).reverse()) {
    if (!name) continue;
    const end = variantEnd(name);
    const utility = name.slice(end).replace(/^!|!$/g, "");
    const variant = name.slice(0, end) + (utility.length < name.length - end ? "!" : "");
    const keys = sets(utility).map((key) => `${variant} ${key}`);
    if (keys.every((key) => taken.has(key))) continue;
    for (const key of keys) taken.add(key);
    kept.push(name);
  }
  const result = kept.reverse().join(" ");
  merged.set(text, result);
  return result;
}
