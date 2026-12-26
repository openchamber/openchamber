import { withoutAnimated } from "./animated";
import type { PageElement, Value, Values } from "./dom";
import { fieldsOf, isList, isNothing, isNumber, isRecord, isWords } from "./guards";
import { lacks } from "./lacks";
import { transitionSpring } from "./motion";
import { mark } from "./walk";

const UNITLESS = new Set(["opacity", "flex", "flexGrow", "flexShrink", "zIndex", "fontWeight", "aspectRatio", "scale", "order", "strokeWidth", "strokeDasharray",
  "gridColumn", "gridColumnStart", "gridColumnEnd", "gridRow", "gridRowStart", "gridRowEnd", "animationIterationCount"]);

const RENAMED = new Map(Object.entries({
  start: "insetInlineStart", end: "insetInlineEnd",
  marginStart: "marginInlineStart", marginEnd: "marginInlineEnd",
  paddingStart: "paddingInlineStart", paddingEnd: "paddingInlineEnd",
  borderStartWidth: "borderInlineStartWidth", borderEndWidth: "borderInlineEndWidth",
  borderStartColor: "borderInlineStartColor", borderEndColor: "borderInlineEndColor",
  borderTopStartRadius: "borderStartStartRadius", borderTopEndRadius: "borderStartEndRadius",
  borderBottomStartRadius: "borderEndStartRadius", borderBottomEndRadius: "borderEndEndRadius",
  tintColor: "color", fontSmoothing: "webkitFontSmoothing",
}));

const sides = (name: string, ...of: string[]) => of.map((side) => name + side);
const WIDE = new Map(Object.entries({
  padding: sides("padding", "Top", "Right", "Bottom", "Left"),
  paddingHorizontal: sides("padding", "Left", "Right"),
  paddingVertical: sides("padding", "Top", "Bottom"),
  margin: sides("margin", "Top", "Right", "Bottom", "Left"),
  marginHorizontal: sides("margin", "Left", "Right"),
  marginVertical: sides("margin", "Top", "Bottom"),
}));

const TRANSITIONS = new Map([
  ["colors", "color,background-color,border-color,outline-color,text-decoration-color,fill,stroke"],
  ["transform", "transform,translate,scale,rotate"], ["shadow", "box-shadow"],
]);

const kebab = (name: string) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const px = (value: Value): string => isNumber(value) ? `${value}px` : String(value);
const degrees = (value: Value): string => isNumber(value) ? `${value}deg` : String(value);
const milliseconds = (value: Value): string => isNumber(value) ? `${value}ms` : String(value);
const joined = (value: Value, write: (item: Value) => string, by = " "): string => isList(value) ? value.map(write).join(by) : write(value);

const step = (value: Value): string => {
  if (!isRecord(value)) return String(value);
  return Object.entries(value).map(([name, amount]) => {
    const write = /^(rotate|skew)/.test(name) ? degrees : /^(translate|perspective)/.test(name) ? px : String;
    return `${name}(${joined(amount, write, ",")})`;
  }).join(" ");
};

const shadow = (value: Value): string => {
  if (!isRecord(value)) return String(value);
  const { inset, x = 0, y = 0, blur = 0, spread, color } = fieldsOf(value);
  return [inset === true ? "inset" : "", px(x), px(y), px(blur), spread == null ? "" : px(spread), color ?? ""].filter(Boolean).join(" ");
};

const WRITTEN = new Map<string, (value: Value) => string>(Object.entries({
  transform: (value: Value) => joined(value, step),
  translate: (value: Value) => joined(value, px),
  rotate: degrees,
  scale: (value: Value) => joined(value, String),
  boxShadow: (value: Value) => joined(value, shadow, ","),
  textShadow: (value: Value) => joined(value, shadow, ","),
  transformOrigin: (value: Value) => joined(value, px),
  fontVariant: (value: Value) => joined(value, String),
  transitionDelay: milliseconds,
  transitionDuration: milliseconds,
  animationDelay: milliseconds,
  animationDuration: milliseconds,
  transitionProperty: (value: Value) => String(value).split(",").map((name) => TRANSITIONS.get(name.trim()) ?? kebab(name.trim())).join(","),
  textAlign: (value: Value) => value === "auto" ? "start" : String(value),
}));

function collect(value: Value, into: Values): Values {
  if (isList(value)) for (const item of value) collect(item, into);
  else if (isRecord(value)) Object.assign(into, value);
  return into;
}

export const collectStyle = (value: Value): Values => collect(value, {});

function write(into: Values, key: string, value: Value): void {
  if (isNothing(value)) return;
  const written = WRITTEN.get(key);
  if (written) into[key] = written(value);
  else if (isWords(value)) into[RENAMED.get(key) ?? key] = isNumber(value) && !UNITLESS.has(key) ? `${value}px` : String(value);
  else lacks(`style ${key}`);
}

function direct(into: Values, { writingDirection, direction, textOverflow }: Values): void {
  if (textOverflow === "ellipsis-start") {
    into.direction = "rtl";
    into.unicodeBidi = "plaintext";
    into.textOverflow = "ellipsis";
    return;
  }
  if (textOverflow === "ellipsis-middle") lacks("style textOverflow ellipsis-middle");
  else if (textOverflow != null) into.textOverflow = textOverflow;
  if (direction === "inherit") into.direction = "inherit";
  const layout = direction === "inherit" ? null : direction;
  if (writingDirection == null || layout == null || writingDirection === layout) {
    if ((writingDirection ?? layout) != null) into.dir = writingDirection ?? layout;
    return;
  }
  into.dir = layout;
  into.unicodeBidi = writingDirection === "auto" ? "plaintext" : "isolate";
  if (writingDirection !== "auto") into.direction = writingDirection;
}

function clamp(into: Values, lines: Value): void {
  if (!isNumber(lines) || lines <= 0) return;
  into.overflow = "hidden";
  if (lines === 1) {
    into.textOverflow ??= "ellipsis";
    into.whiteSpace = "nowrap";
    return;
  }
  into.display = "-webkit-box";
  into.webkitBoxOrient = "vertical";
  into.webkitLineClamp = String(lines);
}

const APART = new Set(["writingDirection", "direction", "textOverflow", "numberOfLines", "pointerEvents", "transitionTimingFunction"]);
export function cssOf(values: Values): Values {
  const into: Values = {};
  for (const key of ["padding", "margin", "paddingHorizontal", "marginHorizontal", "paddingVertical", "marginVertical"]) {
    if (values[key] != null) for (const side of WIDE.get(key)!) write(into, side, values[key]);
  }
  for (const key of Object.keys(values)) if (!APART.has(key) && !WIDE.has(key)) write(into, key, values[key]);
  direct(into, values);
  clamp(into, values.numberOfLines);
  const { pointerEvents, transitionTimingFunction } = values;
  if (pointerEvents === "box-none" || pointerEvents === "box-only") into.touch = pointerEvents;
  else if (pointerEvents != null) into.pointerEvents = pointerEvents;
  if (transitionTimingFunction != null) {
    const spring = transitionSpring(String(transitionTimingFunction));
    into.transitionTimingFunction = spring?.easing ?? String(transitionTimingFunction);
    if (spring) into.transitionDuration = `${spring.duration}ms`;
  }
  return into;
}

const SHORTHANDS = ["border", "borderWidth", "borderColor", "borderStyle", "borderRadius", "flex", "overflow", "gap", "inset", "background"];
const isPartOf = (key: string, wide: string) => {
  if (wide === "gap") return key === "rowGap" || key === "columnGap";
  if (wide === "inset") return /^(top|right|bottom|left|insetInline)/.test(key);
  const kind = /^border(Width|Color|Style|Radius)$/.exec(wide)?.[1];
  return kind ? key.startsWith("border") && key.endsWith(kind) : key.startsWith(wide);
};

const ATTRIBUTES = new Map([["dir", "dir"], ["touch", "data-touch"]]);

export function setStyle(element: PageElement, value: Value): void {
  const facts = element.$page!;
  const before = facts.style ?? {};
  const next = cssOf(withoutAnimated(element, collectStyle(value)));
  const dropped = Object.keys(before).filter((key) => next[key] == null);
  for (const key of dropped) put(element, key, null);
  const rewritten: string[] = [];
  const isStale = (wide: string) => before[wide] !== next[wide] || dropped.some((key) => isPartOf(key, wide)) || rewritten.some((wider) => isPartOf(wide, wider));
  for (const wide of SHORTHANDS) if (isStale(wide)) rewritten.push(wide);
  for (const key of rewritten) if (next[key] != null) put(element, key, String(next[key]));
  for (const key of Object.keys(next)) {
    if (next[key] == null || SHORTHANDS.includes(key)) continue;
    if (before[key] !== next[key] || rewritten.some((wide) => isPartOf(key, wide))) put(element, key, String(next[key]));
  }
  facts.style = next;
}

export function paint(element: PageElement, values: Values): void {
  const css = cssOf(values);
  for (const key of Object.keys(css)) if (css[key] != null) put(element, key, String(css[key]));
}

const isWholePage = (element: PageElement) => element.$page!.class?.startsWith("absolute inset-0") === true;

function touch(element: PageElement, value: string | null): void {
  const whole = isWholePage(element);
  element.style.pointerEvents = whole ? "" : value ?? "";
  if (whole) element.style.zIndex = value === "none" ? "-1" : "";
}

export function settleTouch(element: PageElement): void {
  const value = element.$page!.style?.pointerEvents;
  if (value != null && isWholePage(element)) touch(element, String(value));
}

function put(element: PageElement, key: string, value: string | null): void {
  const attribute = ATTRIBUTES.get(key);
  if (attribute) {
    if (value === null) element.removeAttribute(attribute);
    else element.setAttribute(attribute, value);
    return;
  }
  if (key === "pointerEvents") {
    touch(element, value);
    return;
  }
  if (key === "position") mark(element, "pg-abs", value === "absolute");
  element.style[key] = value ?? "";
}
