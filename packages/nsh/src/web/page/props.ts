import { classes } from "./classes";
import type { PageElement, Value } from "./dom";
import { filled } from "./filled";
import { fieldsOf, isRecord } from "./guards";
import { lacks } from "./lacks";
import { setStyle, settleTouch } from "./style";

export type SetProp = (element: PageElement, value: Value) => void;

export function attribute(element: PageElement, name: string, value: Value): void {
  if (value == null || value === false) element.removeAttribute(name);
  else element.setAttribute(name, value === true ? "true" : String(value));
}

const STATES = ["disabled", "pressed", "expanded", "checked", "selected", "invalid"];

export function setClass(element: PageElement, value: Value): void {
  const facts = element.$page!;
  facts.given = value;
  const own = value ? String(value) : "";
  const text = classes(facts.listed ? `${own} ${facts.listed}` : own);
  if (facts.class === text) return;
  const first = facts.class === undefined;
  facts.class = text;
  if (first) settleTouch(element);
  const { text: names, holes } = filled(text);
  for (const { key, value: size } of holes) element.style.setProperty(key, size);
  const name = facts.base ? `${facts.base} ${names}` : names;
  if (element.className !== name) element.className = name;
}

const table = new Map<string, SetProp>(Object.entries<SetProp>({
  class: setClass,
  classList(element, value) {
    const facts = element.$page!;
    facts.listed = Object.entries(fieldsOf(value)).flatMap(([name, on]) => on ? [name] : []).join(" ");
    setClass(element, facts.given);
  },
  style: setStyle,
  testID: (element, value) => attribute(element, "data-testid", value),
  role: (element, value) => attribute(element, "role", value === "header" ? "heading" : value),
  accessibilityLabel: (element, value) => attribute(element, "aria-label", value),
  accessibilityLevel: (element, value) => attribute(element, "aria-level", value),
  accessibilityLiveRegion: (element, value) => attribute(element, "aria-live", value),
  accessibilityElementsHidden: (element, value) => attribute(element, "aria-hidden", value),
  accessibilityState(element, value) {
    const facts = element.$page!;
    const next = fieldsOf(value);
    for (const key of STATES) {
      if (facts.state?.[key] === next[key]) continue;
      const absent = next[key] === undefined || (next[key] === false && (key === "disabled" || key === "invalid"));
      attribute(element, `aria-${key}`, absent ? null : String(next[key]));
    }
    facts.state = next;
  },
  disabled(element, value) {
    const facts = element.$page!;
    const disabled = value === true;
    if ((facts.disabled ?? false) === disabled) return;
    facts.disabled = disabled;
    if (disabled) element.setAttribute("data-off", "");
    else element.removeAttribute("data-off");
    if (element.tagName === "INPUT") {
      element.disabled = disabled;
      return;
    }
    attribute(element, "aria-disabled", disabled);
    if (disabled) element.removeAttribute("tabindex");
    else if (facts.focusable ?? facts.handlers.has("onPress")) element.tabIndex = 0;
  },
  selectable(element, value) {
    element.style.userSelect = value == null ? "" : value === true ? "text" : "none";
  },
  focusable(element, value) {
    element.$page!.focusable = value === undefined ? undefined : Boolean(value);
    if (value) element.tabIndex = 0;
    else element.removeAttribute("tabindex");
  },
  value(element, value) {
    const text = value == null ? "" : String(value);
    if (element.value !== text) element.value = text;
  },
  placeholder: (element, value) => attribute(element, "placeholder", value),
  readonly: (element, value) => { element.readOnly = value === true; },
  contentClass(element, value) {
    const facts = element.$page!;
    if (!facts.content) {
      const content = element.ownerDocument.createElement("div");
      content.$page = { tag: "view", owner: facts.owner, handlers: new Map(), heard: new Set() };
      while (element.firstChild) content.appendChild(element.firstChild);
      element.appendChild(content);
      facts.content = content;
    }
    setClass(facts.content, value);
  },
  horizontal: (element, value) => { element.style.flexDirection = value === true ? "row" : ""; },
  contentOffset(element, value) {
    if (!isRecord(value)) return;
    const { x = 0, y = 0 } = fieldsOf(value);
    const scroll = () => element.scrollTo({ left: Number(x), top: Number(y), behavior: "instant" });
    if (element.isConnected) scroll();
    else requestAnimationFrame(scroll);
  },
}));

const SILENT = new Set(["children", "accessible", "scrollbar", "fadeDuration", "scrollEventThrottle", "autoCapitalize", "autoCorrect", "autoComplete", "submitBehavior", "selectTextOnFocus", "captureKeys", "masked", "autoFocus", "multiline"]);

export function defineProps(entries: Record<string, SetProp>): void {
  for (const [name, set] of Object.entries(entries)) table.set(name, set);
}

export function setProp(element: PageElement, name: string, value: Value): void {
  const set = table.get(name);
  if (set) set(element, value);
  else if (value !== undefined && !SILENT.has(name)) lacks(`prop ${name}`);
}
