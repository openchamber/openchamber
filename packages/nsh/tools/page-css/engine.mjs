
const BREAKPOINTS = { sm: 40, md: 48, lg: 64, xl: 80, "2xl": 96 };
const CONTAINERS = { "3xs": 16, "2xs": 18, xs: 20, sm: 24, md: 28, lg: 32, xl: 36, "2xl": 42, "3xl": 48, "4xl": 56, "5xl": 64, "6xl": 72, "7xl": 80 };
const UNITS = ["", "pt", "px", "rem"];
const GROUP = 1;
const DATA = 47;
const [MAX, MIN, CONTAINER_MAX, CONTAINER_MIN] = [50, 51, 52, 53];

const on = (state) => `:is([aria-${state}="true"],[data-${state}])`;
const enabled = (state) => `${state}:not([data-off])`;
const STATES = {
  first: [20, ":first-child"], last: [21, ":last-child"], only: [22, ":only-child"], odd: [23, ":nth-child(odd)"], even: [24, ":nth-child(even)"],
  checked: [30, on("checked")], indeterminate: [31, ':is([aria-checked="mixed"],[data-indeterminate])'], selected: [32, on("selected")],
  "focus-within": [33, enabled(":focus-within")], hover: [34, enabled(":hover")], focus: [35, enabled(":is(:focus,[data-focus])")], "focus-visible": [36, enabled(":focus-visible")],
  active: [37, enabled(":active")], enabled: [38, ":not([data-off])"], disabled: [39, "[data-off]"],
  "has-focus-visible": [40, enabled(":is(:focus-visible,:has(:focus-visible))")],
  "aria-busy": [41, '[aria-busy="true"]'], "aria-checked": [42, on("checked")], "aria-expanded": [43, '[aria-expanded="true"]'],
  "aria-invalid": [44, '[aria-invalid="true"]'], "aria-pressed": [45, '[aria-pressed="true"]'], "aria-selected": [46, on("selected")],
};
const NOT_OF_GROUPS = new Set(["first", "last", "only", "odd", "even", "enabled"]);
const PSEUDO = { selection: 10, placeholder: 11 };
const MEDIA = {
  "motion-safe": [48, "(prefers-reduced-motion:no-preference)"], "motion-reduce": [49, "(prefers-reduced-motion:reduce)"],
  portrait: [60, "(orientation:portrait)"], landscape: [61, "(orientation:landscape)"], "pointer-coarse": [65, "(pointer:coarse)"], "pointer-fine": [66, "(pointer:fine)"],
};
const AROUND = { ltr: [62, ":dir(ltr)"], rtl: [63, ":dir(rtl)"], dark: [64, ":is(.nsh-dark,.nsh-dark *)"] };
const ELSEWHERE = { ios: 70, android: 71, terminal: 73 };
const HOVERS = "(hover:hover)";

const key = (order, { unit = 0, value = 0, name = null } = {}) => ({ order, unit, value, name });

function width(query, named) {
  const arbitrary = /^\[\s*([\d.]+)(px|pt|rem|)\s*\]$/.exec(query);
  if (arbitrary) return { css: `${arbitrary[1]}${arbitrary[2] || "px"}`, unit: UNITS.indexOf(arbitrary[2]), value: Number(arbitrary[1]) };
  return query in named ? { css: `${named[query]}rem`, unit: 3, value: named[query] } : null;
}

function variant(name) {
  if (Object.hasOwn(STATES, name)) return { key: key(STATES[name][0]), self: STATES[name][1], ...(name === "hover" && { media: HOVERS }) };
  if (Object.hasOwn(PSEUDO, name)) return { key: key(PSEUDO[name]), pseudo: name };
  if (Object.hasOwn(MEDIA, name)) return { key: key(MEDIA[name][0]), media: MEDIA[name][1] };
  if (Object.hasOwn(AROUND, name)) return { key: key(AROUND[name][0]), self: AROUND[name][1] };
  if (Object.hasOwn(ELSEWHERE, name)) return { key: key(ELSEWHERE[name]), never: true };
  if (name === "web") return { key: key(72) };
  const data = /^data-([a-z0-9-]+)$/.exec(name);
  if (data) return { key: key(DATA, { name: data[1] }), self: `[data-${data[1]}]` };
  const group = /^group-([^/]+)(?:\/(.+))?$/.exec(name);
  if (group) {
    const [, state, of = ""] = group;
    const inner = /^data-/.test(state) ? variant(state) : Object.hasOwn(STATES, state) && !NOT_OF_GROUPS.has(state) ? variant(state) : null;
    if (!inner) return null;
    return { key: key(GROUP, { value: inner.key.order, name: of || null }), group: of, state: inner.self.replace(":not([data-off])", ""), media: inner.media };
  }
  const container = /^@(max-|min-)?([^/]+)(?:\/([\w-]+))?$/.exec(name);
  if (container) {
    const size = width(container[2], CONTAINERS);
    if (!size) return null;
    const max = container[1] === "max-";
    const of = container[3] ?? null;
    return { key: key(max ? CONTAINER_MAX : CONTAINER_MIN, { unit: size.unit, value: max ? -size.value : size.value, name: of }), container: `${of ? `${of} ` : ""}(width${max ? "<" : ">="}${size.css})` };
  }
  const [, bound, query] = /^(max-|min-)?(.+)$/.exec(name);
  const size = width(query, BREAKPOINTS);
  if (!size) return null;
  const max = bound === "max-";
  return { key: key(max ? MAX : MIN, { unit: size.unit, value: max ? -size.value : size.value }), media: `(width${max ? "<" : ">="}${size.css})` };
}

const compareNames = (a, b) => (a === b ? 0 : a === null ? -1 : b === null ? 1 : a < b ? -1 : 1);
const compareKeys = (a, b) => a.order - b.order || a.unit - b.unit || a.value - b.value || compareNames(a.name, b.name);

export function compareRanks(a, b) {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const order = compareKeys(a[i], b[i]);
    if (order) return order;
  }
  return a.length - b.length;
}

const escapeClass = (name) => name.replace(/^\d/, (digit) => `\\3${digit} `).replace(/[^\w\- \\]|\\(?!3)/g, "\\$&");

export function place(name, variants) {
  const found = variants.map(variant);
  if (found.includes(null)) return null;
  const groups = found.filter((each) => each.group !== undefined);
  if (new Set(groups.map((each) => each.group)).size > 1) return null;
  const self = found.map((each) => each.self ?? "").join("");
  const pseudo = found.map((each) => (each.pseudo ? `::${each.pseudo}` : "")).join("");
  const group = groups.length ? `.${escapeClass(groups[0].group ? `group/${groups[0].group}` : "group")}` : "";
  const state = groups.map((each) => each.state).join("");
  const own = `.${escapeClass(name)}`;
  const around = group && `:where(${group}${state}) `;
  const nearest = group && `:not(:where(${group}${state} ${group}:not(${state}) ${own}))`;
  const subject = `${around}${own}${self && `:where(${self})`}${nearest}`;
  const rank = [];
  for (const { key: each } of found) if (!rank.some((other) => compareKeys(other, each) === 0)) rank.push(each);
  return {
    selector: pseudo === "::selection" ? `${subject}::selection,${subject} *::selection` : subject + pseudo,
    media: [...new Set(found.flatMap((each) => each.media ?? []))],
    containers: found.flatMap((each) => each.container ?? []),
    never: found.some((each) => each.never),
    rank: rank.sort((a, b) => compareKeys(b, a)),
  };
}
