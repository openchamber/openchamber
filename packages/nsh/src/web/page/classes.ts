type Groups = readonly string[];
type ByValue = (value: string) => Groups | undefined;

const ALL = ["t", "r", "b", "l"];
const SIDES = new Map<string, Groups>([["", ALL], ["x", ["l", "r"]], ["y", ["t", "b"]], ["t", ["t"]], ["r", ["r"]], ["b", ["b"]], ["l", ["l"]], ["s", ["s"]], ["e", ["e"]]]);
const CORNERS = new Map<string, Groups>([
  ["t", ["tl", "tr"]], ["r", ["tr", "br"]], ["b", ["br", "bl"]], ["l", ["tl", "bl"]], ["tl", ["tl"]], ["tr", ["tr"]], ["br", ["br"]], ["bl", ["bl"]],
  ["s", ["ss", "es"]], ["e", ["se", "ee"]], ["ss", ["ss"]], ["se", ["se"]], ["ee", ["ee"]], ["es", ["es"]],
]);
const LOGICAL = /^(padding|margin|inset|border-width|border-color) [se]$|^radius (ss|se|ee|es)$|^tint$/;
const CORNER = /^radius ./;

const FLEX = ["grow", "shrink", "basis"];
const FIGURES = ["figure", "figure-spacing"];

const exact = new Map<string, Groups>();
const define = (names: string, ...groups: string[]) => { for (const name of names.split(" ")) exact.set(name, groups); };
define("flex inline-flex", "display", "~direction");
define("block inline-block inline flow-root grid inline-grid hidden", "display");
define("box-content box-border", "box-sizing");
define("static relative absolute fixed sticky", "position");
define("visible invisible collapse", "visibility");
define("overflow-hidden overflow-clip overflow-x-hidden overflow-y-hidden overflow-visible", "overflow");
define("corner-squircle corner-round", "corner-shape");
define("flex-row flex-row-reverse flex-col flex-col-reverse", "direction");
define("flex-wrap flex-wrap-reverse flex-nowrap", "flex-wrap");
define("flex-1 flex-auto flex-initial flex-none", ...FLEX);
define("grid-flow-row grid-flow-col grid-flow-dense grid-flow-row-dense grid-flow-col-dense", "grid-flow");
define("italic not-italic", "font-style");
define("underline line-through no-underline", "decoration-line");
define("decoration-solid decoration-double decoration-dotted decoration-dashed decoration-wavy", "decoration-style");
define("decoration-auto decoration-from-font", "decoration-thickness");
define("antialiased subpixel-antialiased", "smoothing");
define("uppercase lowercase capitalize normal-case", "case");
define("text-left text-center text-right text-justify text-start text-end", "align");
define("align-baseline align-text-top align-text-bottom align-middle", "vertical-align");
define("text-ellipsis text-clip", "ellipsis");
define("truncate", "clamp", "ellipsis", "wrap", "overflow");
define("whitespace-nowrap whitespace-normal text-nowrap text-wrap text-pretty text-balance", "wrap");
define("break-all break-normal", "word-break");
define("normal-nums", ...FIGURES);
define("oldstyle-nums lining-nums", "figure");
define("tabular-nums proportional-nums", "figure-spacing");
define("small-caps", "caps");
define("bg-none bg-radial bg-conic", "image");
define("border-solid border-dashed border-dotted border-none border-hidden", "border-style");
define("outline-solid outline-dashed outline-dotted outline-none outline-hidden", "outline-style");
define("ring-inset", "ring-inset");
define("translate-none", "translate-x", "translate-y");
define("scale-none", "scale-x", "scale-y");
define("rotate-none", "rotate");
define("transform-none", "rotate-x", "rotate-y", "rotate-z", "skew-x", "skew-y");
define("backface-hidden backface-visible", "backface");
define("transition transition-all transition-colors transition-opacity transition-shadow transition-transform transition-none", "transition");
define("pointer-events-none pointer-events-auto", "pointer-events");
define("select-none select-text select-auto", "select");
define("space-x-reverse", "space-x-reverse");
define("space-y-reverse", "space-y-reverse");
define("object-contain object-cover object-fill object-none object-scale-down", "object-fit");

const isLength = (value: string) => /^\d*\.?\d+$|^\[(length:|number:)?(-?[\d.]|calc\()|^\((length|number):/.test(value);
const isPosition = (value: string) => /^\[?[\d.]+%\]?$/.test(value);
const only = (...groups: string[]): ByValue => () => groups;
const colored = (width: string, color: string): ByValue => (value) => [value === "" || isLength(value) ? width : color];

const byPrefix = new Map<string, ByValue>();
for (const name of [
  "z", "min-w", "max-w", "min-h", "max-h", "w", "h", "basis", "aspect", "grow", "shrink", "grid-cols", "grid-rows", "auto-cols", "auto-rows",
  "font-features", "tracking", "leading", "indent", "underline-offset", "fill", "caret", "accent", "opacity", "mix-blend", "cursor", "animate",
  "duration", "delay", "ease", "origin", "perspective", "translate-x", "translate-y", "rotate-x", "rotate-y", "rotate-z", "rotate", "scale-x", "scale-y",
  "skew-x", "skew-y", "blur", "brightness", "contrast", "grayscale", "hue-rotate", "invert", "saturate", "sepia", "backdrop-blur", "backdrop-brightness",
  "backdrop-contrast", "backdrop-grayscale", "backdrop-hue-rotate", "backdrop-invert", "backdrop-opacity", "backdrop-saturate", "backdrop-sepia",
  "outline-offset", "gap-x", "gap-y", "space-x", "space-y", "tint", "col-start", "col-end", "row-start", "row-end",
]) byPrefix.set(name, only(name));
for (const [side, sides] of SIDES) {
  byPrefix.set(`p${side}`, only(...sides.map((at) => `padding ${at}`)));
  byPrefix.set(`m${side}`, only(...sides.map((at) => `margin ${at}`)));
}
for (const side of ["x", "y"]) byPrefix.set(`inset-${side}`, only(...SIDES.get(side)!.map((at) => `inset ${at}`)));
for (const [name, side] of [["top", "t"], ["right", "r"], ["bottom", "b"], ["left", "l"], ["start", "s"], ["end", "e"], ["inset-s", "s"], ["inset-e", "e"]]) {
  byPrefix.set(name!, only(`inset ${side}`));
}
byPrefix.set("inset", only(...ALL.map((side) => `inset ${side}`)));
byPrefix.set("size", only("w", "h"));
byPrefix.set("gap", only("gap-x", "gap-y"));
byPrefix.set("line-clamp", only("clamp"));
byPrefix.set("flex", only(...FLEX));
for (const side of ["col", "row"]) byPrefix.set(side, only(`${side}-start`, `${side}-end`));
for (const [name, groups] of Object.entries({
  "justify-items": ["justify-items"], "justify-self": ["justify-self"], justify: ["justify-content"], content: ["align-content"], items: ["align-items"], self: ["align-self"],
  "place-content": ["align-content", "justify-content"], "place-items": ["align-items", "justify-items"], "place-self": ["align-self", "justify-self"],
})) byPrefix.set(name, only(...groups));
for (const [name, axes] of [["translate", ["x", "y"]], ["scale", ["x", "y"]], ["skew", ["x", "y"]]] as const) byPrefix.set(name, only(...axes.map((axis) => `${name}-${axis}`)));
for (const [side, sides] of SIDES) byPrefix.set(side ? `border-${side}` : "border", (value) => {
  const group = value === "" || isLength(value) ? "border-width" : "border-color";
  return sides.map((at) => `${group} ${at}`);
});
byPrefix.set("rounded", only("radius"));
for (const [side, corners] of CORNERS) byPrefix.set(`rounded-${side}`, only(...corners.map((corner) => `radius ${corner}`)));
byPrefix.set("outline", colored("outline-width", "outline-color"));
byPrefix.set("ring", colored("ring", "ring-color"));
byPrefix.set("ring-offset", colored("ring-offset", "ring-offset-color"));
byPrefix.set("inset-ring", colored("inset-ring", "inset-ring-color"));
byPrefix.set("stroke", colored("stroke-width", "stroke"));
byPrefix.set("decoration", colored("decoration-thickness", "decoration-color"));
for (const name of ["shadow", "inset-shadow", "drop-shadow", "text-shadow"]) {
  byPrefix.set(name, (value) => [/^((2xs|xs|sm|md|lg|xl|2xl|none)(\/.*)?|\[(inset_)?-?[\d.].*)?$/.test(value) ? name : `${name}-color`]);
}
for (const stop of ["from", "via", "to"]) byPrefix.set(stop, (value) => [isPosition(value) ? `${stop}-at` : stop]);
byPrefix.set("bg", (value) => [/gradient\(/.test(value) ? "image" : "background"]);
for (const name of ["bg-linear", "bg-gradient", "bg-conic"]) byPrefix.set(name, only("image"));
byPrefix.set("font", (value) => [/^(thin|extralight|light|normal|medium|semibold|bold|extrabold|black|\[\d+\])$/.test(value) ? "weight" : "family"]);
byPrefix.set("object", only("object-position"));
byPrefix.set("text", (value) => {
  const [, line] = /^(?:xs|sm|base|lg|\d?xl)(\/.+)?$/.exec(value) ?? /^\[(?:length:)?-?[\d.][^\]]*\](\/.+)?$/.exec(value) ?? [undefined, null];
  if (line === null) return isLength(value) ? ["size"] : ["color"];
  if (line) return ["size", "leading"];
  return value.startsWith("[") ? ["size"] : ["size", "~leading"];
});

export function groupsOf(utility: string): Groups | undefined {
  const known = exact.get(utility);
  if (known) return known;
  const positive = utility.replace(/^-/, "");
  const open = positive.search(/[[(]/);
  for (let end = positive.length; end > 0; end = positive.lastIndexOf("-", end - 1)) {
    if (open >= 0 && end > open) continue;
    const found = byPrefix.get(positive.slice(0, end));
    if (found) return found(positive.slice(end + 1));
  }
  return undefined;
}

export const stageOf = (groups: Groups): number => (groups.some((group) => LOGICAL.test(group)) ? 2 : groups.some((group) => CORNER.test(group)) ? 1 : 0);

export function splitVariants(name: string): readonly string[] {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < name.length; i++) {
    const char = name[i];
    if (char === "[" || char === "(") depth++;
    else if (char === "]" || char === ")") depth--;
    else if (char === ":" && depth === 0) {
      parts.push(name.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(name.slice(from));
  return parts;
}

export type Hole = { key: string; value: string };

export function holeOf(word: string): Hole | undefined {
  const box = /^((?:.*:)?-?[a-z-]+-\[)(?:color:|length:)?(.+)\]$/.exec(word);
  if (box) return { key: `${box[1]!}]`, value: box[2]! };
  const shade = /^((?:.*:)?(?:bg|text)-)([^[\]/]+)(\/[\d.]+)$/.exec(word);
  return shade ? { key: `${shade[1]!}*${shade[3]!}`, value: `var(--${shade[2]!})` } : undefined;
}

const merged = new Map<string, string>();

export function classes(text: string): string {
  const known = merged.get(text);
  if (known !== undefined) return known;
  const taken = new Set<string>();
  const kept: string[] = [];
  for (const name of text.split(/\s+/).reverse()) {
    if (!name) continue;
    const parts = splitVariants(name);
    const written = parts[parts.length - 1]!;
    const utility = written.replace(/^!|!$/g, "");
    const variant = `${parts.slice(0, -1).sort().join(":")}${utility === written ? "" : "!"} `;
    const groups = groupsOf(utility) ?? [utility];
    if (groups.every((group) => taken.has(variant + group) || (group.startsWith("~") && taken.has(variant + group.slice(1))))) continue;
    for (const group of groups) taken.add(variant + group);
    kept.push(name);
  }
  const result = kept.reverse().join(" ");
  merged.set(text, result);
  return result;
}
