import type { PageElement, Value, Values } from "./dom";
import { isList, isNothing, isNumber, isRecord, isWords } from "./guards";
import { lacks } from "./lacks";

const UNITLESS = new Set(["opacity", "flex", "flexGrow", "flexShrink", "zIndex", "fontWeight", "lineClamp", "aspectRatio", "scale", "order"]);

function collect(value: Value, into: Values): Values {
  if (isList(value)) for (const item of value) collect(item, into);
  else if (isRecord(value)) Object.assign(into, value);
  return into;
}

export const collectStyle = (value: Value): Values => collect(value, {});

export function setStyle(element: PageElement, value: Value): void {
  const facts = element.$page!;
  const before = facts.style ?? {};
  const next = collectStyle(value);
  for (const key of Object.keys(before)) if (next[key] == null) setKey(element, key, null);
  for (const key of Object.keys(next)) if (next[key] != null && before[key] !== next[key]) setKey(element, key, next[key]);
  facts.style = next;
}

function setKey(element: PageElement, key: string, value: Value): void {
  if (!isWords(value) && !isNothing(value)) return lacks(`style ${key}`);
  if (key === "pointerEvents" && element.$page!.class?.startsWith("absolute inset-0")) {
    element.style.zIndex = value === "none" ? "-1" : "";
    element.style.pointerEvents = "";
    return;
  }
  element.style[key] = value === null ? "" : isNumber(value) && !UNITLESS.has(key) ? `${value}px` : String(value);
}
