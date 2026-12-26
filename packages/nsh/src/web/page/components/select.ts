import { getDropdownNavigationKey } from "@/components/ui/dropdown-navigation";

import { keyboardFrame, reduceMotion, safeAreaInsets, windowSize } from "nsh";

import { definePageComponent, pageComponent } from "../components";
import type { Handler, PageElement, PageEvent, Value, Values } from "../dom";
import { focusElement, focusScope } from "../focus";
import { fieldsOf, isHandler, isList, isReader, isWords } from "../guards";
import { lacks } from "../lacks";
import type { Layer, LayerOptions } from "../overlay";
import { createPresence } from "../presence";
import type { PageProps } from "../seam";
import { createTypeahead, findTyped, stepAmong, stepOf } from "../stepping";
import { activeIn, fitToRoom, followMouse, type MenuKit, tabPast } from "./menu";
import { createPopup, describe, EVENTS, LOOKS, looksOf, placingOf, PLACING, type Popup, type Reason, showPopup, touch } from "./popover";

type Entry = { value: string; title: string; disabled: boolean; group: string | null; index: number };
type Row = { key: string; header: string } | { key: string; item: number };
type Renders = (entry: Values) => Value;
type ListRef = { scrollToIndex(to: { index: number; viewPosition: number; animated: boolean }): void };

const MISSING = ["searchable", "cleanable", "cover", "backdropClass", "backdropStyle"];
const SELECT = new Set<string>([
  "items", "value", "defaultValue", "open", "defaultOpen", "placeholder", "disabled", "accessibilityLabel", "accessibilityDescribedBy", "trigger", "empty",
  "listClass", "listStyle", "itemClass", "itemStyle", "groupClass", "groupStyle", "renderItem", "renderGroup", "onChange", ...MISSING, ...PLACING, ...LOOKS, ...EVENTS,
]);
const ROW_HEIGHT = 32;
const SHEET_IN_MS = 280;
const SHEET_OUT_MS = 200;

const isRenders = (value: Value): value is Value & Renders => isHandler(value);
const isListRef = (value: Value): value is Value & ListRef => isHandler(fieldsOf(value).scrollToIndex);
const wordsOf = (value: Value): string | null => isWords(value) ? String(value) : null;

const entriesOf = (items: Value): Entry[] => !isList(items) ? [] : items.map((item, index) => {
  const { value, title, disabled, group } = fieldsOf(item);
  return { value: String(value), title: String(title), disabled: disabled === true, group: wordsOf(group), index };
});

const rowsOf = (entries: readonly Entry[]): Row[] => entries.flatMap(({ value, group, index }): Row[] => {
  const row = { key: `item ${value}`, item: index };
  return group !== null && group !== entries[index - 1]?.group ? [{ key: `group ${index}`, header: group }, row] : [row];
});

function sheetLooks(props: PageProps): PageProps {
  const insets = safeAreaInsets();
  const lift = () => Math.max(0, keyboardFrame().height - insets().bottom);
  const away = { translate: "0px 100%" };
  const moves = (ms: number, easing: string) => ({ transitionProperty: "translate", transitionDuration: reduceMotion() ? 0 : ms, transitionTimingFunction: easing });
  return {
    get popupClass() { return props.popupClass; },
    get popupStyle() {
      const place = { position: "absolute", left: 0, right: 0, bottom: lift(), maxHeight: windowSize().height - insets().top - lift() };
      return [place, props.popupStyle, { translate: "0px 0px", ...moves(SHEET_IN_MS, "ease-out") }];
    },
    popupStartingStyle: away,
    get popupEndingStyle() { return { ...away, ...moves(SHEET_OUT_MS, "ease-in") }; },
  };
}

function select(kit: MenuKit, props: PageProps): Value {
  const { seam, element, prop, insert, events } = kit;
  const { signal, computed, renderEffect, untracked, batch, cleanup } = seam.reactive;
  for (const name of MISSING) if (props[name]) lacks(`select ${name}`);
  const sheet = touch();
  const popup = createPopup(kit, props, SELECT);
  const trigger = describe(kit, popup, "listbox") ?? popup.host;
  const isOff = () => untracked(() => props.disabled) === true;

  const entries = computed(() => entriesOf(props.items));
  const own = signal<string | null>(wordsOf(untracked(() => props.defaultValue)));
  const chosen = () => props.value === undefined ? own() : wordsOf(props.value);
  const chosenEntry = () => entries().find(({ value }) => value === chosen());
  const width = signal(0);
  const made = new Map<number, PageElement>();
  const typeahead = createTypeahead();
  let list: ListRef | null = null;
  let scroller: PageElement | null = null;
  let box: PageElement | null = null;
  let pointed = -1;
  let wanted = -1;
  let opens: "first" | "last" | null = null;

  const change = (open: boolean, reason: Reason) => { if (!open || !isOff()) popup.change(open, reason); };
  const enabled = () => untracked(entries).flatMap(({ disabled, index }) => disabled ? [] : index);
  const current = (): number => {
    if (wanted >= 0) return wanted;
    const active = activeIn(trigger);
    for (const [index, row] of made) if (row === active) return index;
    return -1;
  };
  const choose = (index: number) => {
    const entry = untracked(entries)[index];
    if (!entry || entry.disabled || !untracked(popup.isOpen)) return;
    take(entry);
    change(false, "select");
  };
  const take = ({ value }: Entry) => {
    if (untracked(chosen) === value) return;
    kit.emit(popup.host, props, "onChange", { value });
    if (untracked(() => props.value) === undefined) batch(() => own.set(value));
  };
  const reach = (index: number) => {
    pointed = -1;
    const row = made.get(index);
    wanted = row ? -1 : index;
    if (row) focusElement(row);
    const at = untracked(rows).findIndex((each) => "item" in each && each.item === index);
    if (!scroller || !list || at < 0) return;
    const view = scroller.getBoundingClientRect();
    const place = row?.getBoundingClientRect();
    if (place && place.top >= view.top && place.top + place.height <= view.top + view.height) return;
    const isAbove = place ? place.top < view.top : index < (made.keys().next().value ?? 0);
    const header = untracked(rows)[at - 1];
    list.scrollToIndex({ index: isAbove && header && "header" in header ? at - 1 : at, viewPosition: isAbove ? 0 : 1, animated: false });
  };
  const type = (event: PageEvent, from: number): number | undefined => {
    if (event.repeat) return undefined;
    const texts = untracked(entries).map(({ disabled, title }) => disabled ? undefined : title);
    return findTyped(texts, from, typeahead.push(event.key, event.timeStamp));
  };
  const keys = (event: PageEvent): boolean => {
    const control = untracked(popup.isOpen) && !event.isComposing ? getDropdownNavigationKey(event) : null;
    if (!control && (event.altKey || event.ctrlKey || event.metaKey || event.isComposing)) return false;
    const space = event.key === " " && !typeahead.typing(event.timeStamp);
    const isLetter = !space && [...event.key].length === 1;
    if (!untracked(popup.isOpen)) {
      if (isLetter) {
        const found = type(event, untracked(chosenEntry)?.index ?? -1);
        if (found !== undefined) take(untracked(entries)[found]!);
        return true;
      }
      if (event.shiftKey || !(space || event.key === "Enter" || event.key === "ArrowDown" || event.key === "ArrowUp")) return false;
      if (event.repeat) return true;
      opens = event.key === "ArrowUp" ? "last" : "first";
      change(true, "triggerPress");
      return true;
    }
    if (event.key === "Tab") {
      change(false, "focus");
      tabPast(seam.root, trigger, event.shiftKey);
      return true;
    }
    const way = event.shiftKey ? undefined : stepOf(control ?? event.key);
    if (way) {
      const page = Math.floor((scroller?.clientHeight ?? 0) / (made.get(current())?.offsetHeight || ROW_HEIGHT));
      const stops = way === "next" ? "pageDown" : way === "previous" ? "pageUp" : undefined;
      const next = stepAmong(enabled(), current(), stops ?? way, stops ? 1 : Math.max(1, page));
      if (next !== undefined) reach(next);
      return true;
    }
    if (event.key === "Enter" || space) {
      if (!event.repeat) choose(current());
      return true;
    }
    if (!isLetter) return false;
    const found = type(event, current());
    if (found !== undefined) reach(found);
    return true;
  };

  const rows = computed(() => rowsOf(entries()));
  const drawn = (made: PageElement, name: string, entry: () => Values, title: () => string) => {
    const shown = computed(() => JSON.stringify(entry()));
    insert(made, () => {
      const render = props[name];
      if (!isRenders(render)) return computed(title);
      shown();
      const holder = element("view");
      prop(holder, "style", { flex: "1 1 auto", minWidth: 0 });
      insert(holder, untracked(() => render(entry())));
      return holder;
    });
  };
  const header = (title: () => string): PageElement => {
    const made = element("view");
    prop(made, "role", "header");
    renderEffect(() => prop(made, "class", props.groupClass));
    renderEffect(() => prop(made, "style", props.groupStyle));
    drawn(made, "renderGroup", () => ({ title: title() }), title);
    return made;
  };
  const option = (index: () => number): PageElement => {
    const entry = () => entries()[index()] ?? { value: "", title: "", disabled: false, group: null, index: -1 };
    const row = element("view");
    prop(row, "role", "option");
    renderEffect(() => prop(row, "class", props.itemClass));
    renderEffect(() => prop(row, "style", props.itemStyle));
    renderEffect(() => prop(row, "accessibilityLabel", entry().title));
    renderEffect(() => prop(row, "disabled", entry().disabled));
    renderEffect(() => prop(row, "accessibilityState", { selected: entry().value === chosen(), disabled: entry().disabled }));
    events.listen(row, "onPress", kit.handler(() => choose(untracked(index))));
    followMouse(kit, row, () => {
      const at = untracked(index);
      if (untracked(entry).disabled || current() === at) return;
      wanted = -1;
      pointed = at;
      focusElement(row);
    });
    events.listen(row, "onMouseLeave", kit.handler(() => {
      if (pointed !== untracked(index)) return;
      pointed = -1;
      if (activeIn(row) === row) box?.focus({ preventScroll: true });
    }));
    renderEffect(() => {
      const at = index();
      made.set(at, row);
      if (wanted === at) {
        wanted = -1;
        focusElement(row);
      }
      cleanup(() => { if (made.get(at) === row) made.delete(at); });
    });
    drawn(row, "renderItem", entry, () => entry().title);
    return row;
  };
  const row = (item: Value): Value => {
    const at = computed(() => fieldsOf(isReader(item) ? item() : null));
    return () => {
      const first = at();
      return "header" in first ? untracked(() => header(() => String(at().header ?? ""))) : untracked(() => option(() => Number(at().item ?? -1)));
    };
  };
  const build = (): Value => {
    const view = kit.make("scroll", "div", "pg-s pg-menu");
    scroller = view;
    prop(view, "role", "listbox");
    renderEffect(() => prop(view, "class", props.listClass));
    renderEffect(() => prop(view, "style", props.listStyle));
    if (!sheet) view.style.maxHeight = `${untracked(windowSize).height}px`;
    const listProps: PageProps = {
      get each() { return rows(); },
      viewport: "parent",
      estimatedItemSize: ROW_HEIGHT,
      keyExtractor: (item: Value) => fieldsOf(item).key,
      children: row,
      ref: (ref: Value) => { if (isListRef(ref)) list = ref; },
    };
    insert(view, pageComponent("List")!(listProps, () => null));
    const none = computed(() => entries().length === 0);
    return [view, () => none() ? props.empty : null];
  };

  const looks = sheet ? sheetLooks(props) : props;
  const shown: PageProps = {
    get popupClass() { return looks.popupClass; },
    get popupStyle() { return sheet ? looks.popupStyle : [{ width: width() }, looks.popupStyle]; },
    get popupStartingClass() { return looks.popupStartingClass; },
    get popupStartingStyle() { return looks.popupStartingStyle; },
    get popupEndingClass() { return looks.popupEndingClass; },
    get popupEndingStyle() { return looks.popupEndingStyle; },
    get children() { return untracked(build); },
  };
  const cancel = (reason: Reason) => {
    if (!untracked(popup.isOpen)) return;
    popup.emit("onCancel");
    change(false, reason);
  };
  const position: Handler = (placed) => { if (box && scroller) fitToRoom(box, scroller, placed); };
  const options = (): LayerOptions => sheet ? { trigger, onBackdropPress: () => cancel("pressOutside") } : {
    ...placingOf(props), anchor: trigger, trigger, onPosition: position, onPressOutside: () => cancel("pressOutside"),
  };

  const measure = () => batch(() => width.set(trigger.offsetWidth));
  (trigger.$page!.sized ??= new Set()).add(measure);
  kit.observe(trigger);
  cleanup(() => trigger.$page!.sized?.delete(measure));
  if (!trigger.$page!.role) prop(trigger, "role", "combobox");
  renderEffect(() => { if (props.accessibilityLabel != null) prop(trigger, "accessibilityLabel", props.accessibilityLabel); });
  renderEffect(() => { if (props.accessibilityDescribedBy != null) prop(trigger, "accessibilityDescribedBy", props.accessibilityDescribedBy); });
  renderEffect(() => prop(trigger, "disabled", props.disabled === true));
  renderEffect(() => prop(trigger, "accessibilityValue", { text: chosenEntry()?.title ?? props.placeholder }));
  cleanup(events.also(trigger, "onPress", () => {
    opens = null;
    change(!untracked(popup.isOpen), "triggerPress");
  }));
  cleanup(events.keys(trigger, keys));

  const presence = createPresence(seam, popup.isOpen, looksOf(shown));
  const entering = {
    ...presence,
    entered() {
      if (sheet) void box?.offsetHeight;
      presence.entered();
    },
  };
  renderEffect(() => { if (popup.isOpen()) untracked(measure); });
  showPopup(kit, shown, popup, entering, options, (layer: Layer) => {
    box = layer.box;
    box.tabIndex = -1;
    events.listen(box, "onContextMenu", kit.idle);
    cleanup(events.keys(box, keys));
    renderEffect(() => {
      if (!popup.isOpen()) return;
      untracked(() => {
        const how = opens;
        opens = null;
        typeahead.clear();
        const entry = chosenEntry();
        const start = entry && !entry.disabled ? entry.index : how && stepAmong(enabled(), -1, how, 1);
        wanted = -1;
        focusScope(layer.box, {
          restore: () => trigger,
          onEscape: () => cancel("cancel"),
          initial() {
            if (start == null) return sheet ? null : box;
            reach(start);
            return null;
          },
        });
      });
    });
    cleanup(() => {
      box = scroller = list = null;
      wanted = pointed = -1;
    });
  });
  return popup.host;
}

export function defineSelect(kit: MenuKit): void {
  definePageComponent("Select", (props) => select(kit, props));
}
