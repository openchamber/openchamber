import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { __unstable__loadDesignSystem as loadDesignSystem } from "tailwindcss";

import { classes, groupsOf, holeOf, splitVariants, stageOf } from "../../src/web/page/classes.ts";
import { compareRanks, place } from "./engine.mjs";
import { strangersTo } from "./strangers.ts";
import { holesOf, textsOf, wordsOf } from "./words.ts";

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const target = path.join(packageDir, "src/web/page/utilities.generated.json");
const read = (file) => readFileSync(path.join(packageDir, file), "utf8");
const ROOT_SIZE = 16;
const CURVE_REACH = 1.528;
const CURVE = "superellipse(1.7)";

const sources = readdirSync(path.join(packageDir, "src"), { recursive: true })
  .filter((file) => /\.tsx?$/.test(file) && !/(^|[/\\])\._|\.states\.tsx?$/.test(file) && !file.startsWith(path.join("web", "page")))
  .sort()
  .map((file) => read(path.join("src", file)));
const texts = sources.flatMap(textsOf);

const { dark: tokens } = JSON.parse(read("theme/themes/openchamber.theme.json")).cssVars;
const names = Object.keys(tokens);
const colors = names.filter((name) => !name.startsWith("font-"));
const named = new Set(texts.filter((each) => each.named).flatMap(({ text }) => wordsOf(text)));
const words = new Set(texts.flatMap(({ text }) => wordsOf(text)));
for (const name of colors) words.add(`text-${name}`).add(`bg-${name}`);

const { radius } = JSON.parse(read("nsh.json")).tailwind;
const theme = readFileSync(fileURLToPath(import.meta.resolve("tailwindcss/theme.css")), "utf8").replace("@theme default {", "@theme default inline {");
const system = await loadDesignSystem(`${theme}
@theme inline {
${colors.map((name) => `--color-${name}: var(--p-${name});`).join("\n")}
${Object.entries(radius).map(([name, size]) => `--radius-${name}: ${size / ROOT_SIZE}rem;`).join("\n")}
--font-sans: var(--p-font-sans); --font-mono: var(--p-font-mono);
}
@tailwind utilities;`, { loadStylesheet: async () => { throw new Error("no stylesheet to load"); } });

const WRAPS = { nowrap: "text-wrap-mode:nowrap;text-wrap-style:auto;", wrap: "text-wrap-mode:wrap;text-wrap-style:auto;" };
const OWN = {
  "corner-squircle": `--pg-curve:${CURVE_REACH};corner-shape:${CURVE};`,
  "corner-round": "--pg-curve:1;corner-shape:round;",
  "whitespace-nowrap": WRAPS.nowrap, "text-nowrap": WRAPS.nowrap, "whitespace-normal": WRAPS.wrap, "text-wrap": WRAPS.wrap,
  "text-balance": "text-wrap-mode:wrap;text-wrap-style:balance;", "text-pretty": "text-wrap-mode:wrap;text-wrap-style:pretty;",
  "overflow-x-hidden": "overflow:hidden;", "overflow-y-hidden": "overflow:hidden;", "tint-current": "",
};
const IMPLIED = {
  flex: "flex-direction:row;", "inline-flex": "flex-direction:row;", grid: "align-content:normal;", "inline-grid": "align-content:normal;",
  shrink: "overflow-wrap:break-word;", "flex-1": "overflow-wrap:break-word;", "flex-auto": "overflow-wrap:break-word;", "flex-initial": "overflow-wrap:break-word;",
};
export const MARKS = /^(group(\/.+)?|@container(\/.+)?|will-change-.+|isolation-auto|appearance-(none|auto)|transform(-gpu|-cpu|-flat)?|glass(-.+)?)$/;

const IGNORED = new Set(`
whitespace-pre-wrap whitespace-pre whitespace-pre-line break-words wrap-anywhere [overflow-wrap:anywhere] align-super order-first overscroll-none overflow-x-auto box-decoration-clone
flex-shrink-0 min-w-max h-[1lh]
max-h-[40vh] max-h-[46vh] max-h-[50vh] max-h-[60vh]
transition-[opacity,transform] transition-[opacity,transform,color] transition-[height] transition-[width] text-success text-interactive-hover-foreground text-oc-composer-foreground
[&>svg]:me-1 [&_img]:h-auto [&_img]:max-w-full [&_.git-identity-label]:hidden sm:[&_.git-identity-label]:inline hit-slop-x-1 typography-markdown-body git-identity-label markdown-mermaid-fullscreen
oc-group oc-group-label oc-ui-block-text oc-ui-block-title selection:text-interactive-selection-foreground start end inset-e-[calc(1.625rem*var(--padding-scale,1))] inset-e-[calc(2.625rem*var(--padding-scale,1))]
`.trim().split(/\s+/));

const properties = new Map();
const curved = new Set(texts.filter(({ text }) => /corner-squircle/.test(text) || /WINDOW_CORNERS/.test(text)).flatMap(({ text }) => wordsOf(text)).filter((word) => word.startsWith("rounded")));

function bodyOf(utility) {
  if (Object.hasOwn(OWN, utility)) return OWN[utility];
  const tint = /^tint-(.+)$/.exec(utility);
  const [css] = system.candidatesToCss([tint ? `text-${tint[1]}` : utility]);
  if (!css) return null;
  const [rule, ...registered] = css.split(/^(?=@property )/m);
  for (const each of registered) properties.set(/--[\w-]+/.exec(each)[0], each.replace(/\s+/g, " ").trim());
  let body = rule.slice(rule.indexOf("{") + 1, rule.lastIndexOf("}")).replace(/\s*\n\s*/g, "").replace(/([;{]|^)([\w-]+): /g, "$1$2:");
  body = body.replace(/calc\((-?[\d.]+)rem \* (-?[\d.]+)\)/g, (_, size, count) => `${Number((size * count).toFixed(5))}rem`);
  if (/^-?(text|leading)-/.test(utility)) {
    if (groupsOf(utility)?.includes("leading") && !body.includes("--tw-leading")) body = body.replace(/line-height:([^;]+)/, "--tw-leading:$1;$&");
  }
  body = body.replace(/var\(--(?!p-)([\w-]+)/g, (whole, name) => (colors.includes(name) ? `var(--p-${name}` : whole));
  if (curved.has(utility)) body = body.replace(/(radius):([^;]+)/g, `$1:calc($2*var(--pg-curve,1))`);
  return body;
}

const CHILDREN = /^:where\(& > :not\(:last-child\)\)\s*\{([\s\S]*)\}$/;
const minified = (css) => css.replace(/\s*([{};,>])\s*/g, "$1").replace(/;}/g, "}");
const rules = [];
const keys = [...new Set(texts.flatMap(holesOf).map((word) => holeOf(word).key))].sort();
const filled = new Map(keys.map((key, i) => [key, `--pg-v${i}`]));
const fixed = [...words].filter((word) => filled.has(holeOf(word)?.key)).sort();
for (const name of filled.values()) properties.set(name, `@property ${name}{syntax:"*";inherits:false}`);
const unknown = [];
const idle = [];
for (const word of [...words, ...keys].sort()) {
  if (IGNORED.has(word)) continue;
  const parts = splitVariants(word);
  const written = parts.at(-1);
  const hole = filled.get(word);
  const utility = hole ? written.replace("[]", `[var(${hole})]`).replace("*", `[var(${hole})]`) : written.replace(/^!|!$/g, "");
  if (MARKS.test(utility) && !utility.startsWith("@container")) {
    if (named.has(word) || word.startsWith("group/")) idle.push(word);
    continue;
  }
  const groups = groupsOf(utility) ?? (utility.startsWith("@container") ? ["container"] : null);
  const placed = groups && place(word, parts.slice(0, -1));
  const body = placed && bodyOf(utility);
  if (body == null) {
    unknown.push(word);
    continue;
  }
  if (placed.never) {
    idle.push(word);
    continue;
  }
  const around = (inside) => {
    const [, children] = CHILDREN.exec(inside) ?? [];
    let css = children ? `:where(${placed.selector})>:where(:not(:last-child)){${children}}` : `${placed.selector}{${inside}}`;
    for (const each of placed.containers) css = `@container ${each}{${css}}`;
    return placed.media.length ? `@media ${placed.media.join(" and ")}{${css}}` : css;
  };
  const important = !hole && utility !== written;
  const strong = (css) => (important ? css.replace(/;/g, " !important;") : css);
  if (Object.hasOwn(IMPLIED, utility)) rules.push({ word, stage: -1, groups, rank: placed.rank, important, css: around(strong(IMPLIED[utility])), utility });
  if (!body) idle.push(word);
  else rules.push({ word, stage: stageOf(groups), groups, rank: placed.rank, important, css: around(strong(body)), utility });
}
const hides = ({ utility }) => Number(utility === "hidden");
const setsLine = ({ utility }) => (/^text-.*\//.test(utility) ? 0 : 1);
rules.sort((a, b) =>
  Number(a.important) - Number(b.important) || Number(b.stage === -1) - Number(a.stage === -1) || compareRanks(a.rank, b.rank) || a.stage - b.stage ||
  b.groups.length - a.groups.length || setsLine(a) - setsLine(b) || hides(a) - hides(b) || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));

const css = rules.map((rule) => minified(rule.css));
const used = css.join("");
const KEYFRAMES = [...theme.matchAll(/@keyframes (\w+) \{[\s\S]*?\n {2}\}/g)].filter(([, name]) => used.includes(`${name} `)).map(([text]) => minified(text.replace(/\s+/g, " ")));
const output = {
  tokens: names.filter((name) => used.includes(`var(--p-${name})`)),
  filled: Object.fromEntries(filled),
  fixed,
  css: ["@property --pg-curve{syntax:\"*\";inherits:false}", ...[...properties].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, each]) => minified(each)), ...KEYFRAMES, ...css],
};

export { rules, texts, unknown, words };

if (import.meta.main) {
  const text = JSON.stringify(output).replaceAll('","', '",\n"').replace('"css":["', '"css":[\n"') + "\n";
  if (process.argv.includes("--print")) process.stdout.write(text);
  else if (process.argv.includes("--report")) report();
  else {
    const strange = [...new Set(sources.flatMap(strangersTo({ filled: keys, drawn: rules.map(({ word }) => word), idle, ignored: [...IGNORED] })).map(({ word }) => word))];
    if (strange.length) {
      console.error(`No rule for ${strange.join(" ")}. If the engine does not know them either, add them to IGNORED.`);
      process.exitCode = 1;
    }
    writeFileSync(target, text);
    writeFileSync(path.join(packageDir, "tests/ui/page-classes.cases.json"), cases(process.argv.includes("--all")));
  }
}

function cases(all) {
  const drawn = rules.filter((rule) => rule.stage >= 0 && !filled.has(rule.word));
  const position = new Map(drawn.map((rule, i) => [rule.word, i]));
  const utilityOf = (word) => splitVariants(word).at(-1).replace(/^!|!$/g, "");
  const seen = new Set();
  const texts_ = [...new Set(texts.filter(({ named }) => named).map(({ text }) => wordsOf(text).join(" ")))].sort((a, b) => b.length - a.length);
  const merged = texts_.flatMap((text) => {
    const words = text.split(" ").filter((word) => position.has(word));
    const kept = classes(words.join(" ")).split(" ");
    const facts = [
      ...words.map((word) => (groupsOf(utilityOf(word)) ?? []).join()),
      ...words.filter((word) => !kept.includes(word)).map((word) => `-${word}`),
    ];
    if (words.length < 2 || (!all && facts.every((fact) => seen.has(fact)))) return [];
    for (const fact of facts) seen.add(fact);
    return [[words.join(" "), kept.sort((a, b) => position.get(a) - position.get(b)).join(" ")]];
  });
  const variants = [...new Map(drawn.filter(({ important, word }) => !important && !/(^|:)(selection|placeholder):/.test(word)).map(({ word }) => [splitVariants(word).slice(0, -1).sort().join(":"), splitVariants(word).slice(0, -1).join(":")])).values()];
  return `${JSON.stringify({ colors, filled: keys, merged, variants, drawn: drawn.map(({ word }) => word), idle, ignored: [...IGNORED] }).replaceAll("],[", "],\n[")}\n`;
}

function report() {
  const counts = new Map();
  for (const { text, named: sure } of texts) if (sure) for (const word of wordsOf(text)) counts.set(word, (counts.get(word) ?? 0) + 1);
  const missing = new Set(unknown);
  console.log("rules", rules.length, "css bytes", used.length, "tokens", output.tokens.length);
  console.log("without a rule, in a class:", [...counts].filter(([word]) => missing.has(word)).map(([word, count]) => `${word} ${count}`).join("  "));
  const partial = new Map();
  for (const { text, named: sure } of texts) if (sure) for (const word of text.split(/\s+/)) if (/[^\0]/.test(word) && word.includes("\0")) partial.set(word.replaceAll("\0", "$"), 1);
  console.log("filled in later:", [...partial.keys()].join("  "));
  const position = new Map(rules.filter((rule) => rule.stage >= 0).map((rule, i) => [rule.word, i]));
  const wrong = new Map();
  for (const { text } of texts) {
    const kept = classes(wordsOf(text).join(" ")).split(" ").filter((word) => position.has(word));
    for (const [i, a] of kept.entries()) for (const b of kept.slice(i + 1)) {
      const [first, second] = [a, b].map((word) => ({ variant: splitVariants(word).slice(0, -1).sort().join(":"), groups: groupsOf(splitVariants(word).at(-1).replace(/^!|!$/g, "")) }));
      if (!first.groups || !second.groups || first.variant !== second.variant || !first.groups.some((group) => second.groups.includes(group)) || position.get(a) < position.get(b)) continue;
      const pair = `${a} … ${b}`;
      wrong.set(pair, (wrong.get(pair) ?? new Set()).add(text.slice(0, 160)));
    }
  }
  console.log("order the sheet cannot keep:", wrong.size);
  for (const [pair, where] of wrong) console.log(" ", pair, "|", [...where].slice(0, 2).join(" || "));
}
