import type { PageElement, Value, Values } from "./dom";
import type { PageFocus } from "./focus";
import { fieldsOf, isList, isRef } from "./guards";
import type { Handlers } from "./handlers";
import { attribute, defineProps } from "./props";
import { elementOf } from "./view-ref";

const ROLES = new Map([["header", "heading"], ["image", "img"], ["imagebutton", "button"], ["keyboardkey", "button"], ["adjustable", "slider"], ["summary", "status"], ["togglebutton", "button"], ["dropdownlist", "combobox"]]);
const NO_ROLE = new Set(["none", "text"]);
const RANGES = new Set(["slider", "scrollbar", "spinbutton", "progressbar", "meter"]);
const SAYS_NOT_SELECTED = new Set(["tab", "option", "row", "gridcell", "treeitem"]);

let ids = 0;

export type PageAccessibility = { pressable(element: PageElement): void };

export function createAccessibility(page: Handlers, focus: PageFocus): PageAccessibility {
  const roleOf = (element: PageElement): string | null => {
    const { role } = element.$page!;
    if (role && !NO_ROLE.has(role)) return ROLES.get(role) ?? role;
    if (role === "text") return null;
    return page.hears(element, "onPress") || page.hears(element, "onLongPress") ? "button" : null;
  };
  const say = (element: PageElement) => {
    const { named = {} } = element.$page!;
    const role = roleOf(element);
    const range = role !== null && RANGES.has(role);
    const value = fieldsOf(named.value);
    attribute(element, "aria-valuemin", range ? value.min : null);
    attribute(element, "aria-valuemax", range ? value.max : null);
    attribute(element, "aria-valuenow", range ? value.now : null);
    attribute(element, "aria-valuetext", range ? value.text : null);
    const unsaid = range || element.tagName === "INPUT" || element.tagName === "TEXTAREA" ? null : value.text ?? value.now;
    const words = [unsaid === String(named.label ?? "") ? null : unsaid, named.description, named.hint].filter((part) => part != null && part !== "");
    attribute(element, "aria-description", words.length ? words.join(", ") : null);
  };
  const keep = (element: PageElement, name: string, value: Value) => {
    const facts = element.$page!;
    facts.named = { ...facts.named, [name]: value };
    say(element);
  };
  const setRole = (element: PageElement) => {
    attribute(element, "role", roleOf(element));
    if (element.$page!.named) say(element);
  };
  const setState = (element: PageElement) => {
    const facts = element.$page!;
    const state = facts.state ?? {};
    const role = roleOf(element);
    const said = facts.said ?? {};
    const next: Values = {};
    const set = (name: string, value: Value) => {
      next[name] = value == null ? null : String(value);
      if ((said[name] ?? null) !== next[name]) attribute(element, name, next[name]);
    };
    set("aria-disabled", facts.disabled || state.disabled ? true : null);
    set("aria-selected", state.selected || (state.selected === false && role !== null && SAYS_NOT_SELECTED.has(role)) ? state.selected : null);
    set("aria-checked", state.checked);
    set("aria-busy", state.busy || null);
    set("aria-expanded", state.expanded);
    set("aria-haspopup", state.hasPopup ? (role === "combobox" ? "listbox" : true) : null);
    set("aria-pressed", state.pressed);
    set("aria-current", state.current || null);
    set("aria-invalid", state.invalid || null);
    facts.said = next;
  };
  const idOf = (value: Value): string | null => {
    if (!isRef(value)) return null;
    const element = elementOf(value) ?? page.seam.engine.viewOf(value);
    if (!element) return null;
    if (!element.id) element.id = `pg-${++ids}`;
    return element.id;
  };
  const relate = (name: string) => (element: PageElement, value: Value) => {
    const targets = isList(value) ? value : [value];
    const link = () => {
      const found = targets.flatMap((target) => idOf(target) ?? []);
      attribute(element, name, found.length ? found.join(" ") : null);
      return found.length === targets.length;
    };
    if (value == null) attribute(element, name, null);
    else if (!link()) queueMicrotask(link);
  };
  const setHidden = (element: PageElement, value: Value) => {
    element.$page!.hidden = value === true;
    attribute(element, "aria-hidden", value === true ? true : null);
    focus.updateStop(element);
  };
  defineProps({
    role(element, value) {
      element.$page!.role = value == null ? undefined : String(value);
      setRole(element);
      if (element.$page!.state) setState(element);
    },
    accessibilityLabel(element, value) {
      attribute(element, "aria-label", value);
      if (element.$page!.named || value == null) keep(element, "label", value);
      else element.$page!.named = { label: value };
    },
    accessibilityHint: (element, value) => keep(element, "hint", value),
    accessibilityDescription: (element, value) => keep(element, "description", value),
    accessibilityValue: (element, value) => keep(element, "value", value),
    accessibilityLevel: (element, value) => attribute(element, "aria-level", value),
    accessibilityLiveRegion: (element, value) => attribute(element, "aria-live", value === "none" ? null : value),
    accessibilityElementsHidden: setHidden,
    importantForAccessibility: (element, value) => setHidden(element, value === "no-hide-descendants"),
    accessibilityActiveDescendant: relate("aria-activedescendant"),
    accessibilityControls: relate("aria-controls"),
    accessibilityDescribedBy: relate("aria-describedby"),
    accessibilityState(element, value) {
      element.$page!.state = fieldsOf(value);
      setState(element);
    },
    nativeID: (element, value) => attribute(element, "id", value),
    focusable(element, value) {
      element.$page!.focusable = value == null ? undefined : value === true;
      focus.updateStop(element);
    },
    disabled(element, value) {
      const facts = element.$page!;
      const disabled = value === true;
      if ((facts.disabled ?? false) === disabled) return;
      facts.disabled = disabled;
      attribute(element, "data-off", disabled);
      if (element.tagName === "INPUT" || element.tagName === "TEXTAREA") element.disabled = disabled;
      else {
        if (element.classList.contains("group")) element.classList.toggle("pg-off", disabled);
        focus.updateStop(element);
        focus.updateInside(element, disabled);
      }
      setState(element);
    },
  });
  return {
    pressable(element) {
      if (!element.$page!.role || element.$page!.role === "none") setRole(element);
    },
  };
}
