import { definePageComponent, pageComponent } from "../components";
import type { PageElement, PageEvent, Value, Values } from "../dom";
import { fieldsOf, isHandler, isList, isReader, isRef, isSettable, isWords } from "../guards";
import { lacks } from "../lacks";
import { attribute } from "../props";
import type { PageProps } from "../seam";
import { stepAmong, stepOf, type Step } from "../stepping";
import { elementOf } from "../view-ref";
import { followMouse, type MenuKit } from "./menu";
import { touch, without } from "./popover";

type Entry = { id: string; label: string; group: string | null; disabled: boolean; checked: boolean; given: Values };
type Row = { key: string; header: string } | { key: string; line: true } | { key: string; item: number };
type Renders = (entry: Values) => Value;
type ListRef = { scrollToIndex(to: { index: number; viewPosition: number; animated: boolean }): void };

const OWN = new Set([
  "items", "query", "defaultQuery", "searchable", "filterable", "placeholder", "autoFocus", "loading", "separator", "accessibilityLabel", "searchAccessibilityLabel",
  "searchBarClass", "searchBarStyle", "searchClass", "searchStyle", "listClass", "listStyle", "itemClass", "itemStyle", "groupClass", "groupStyle", "separatorClass", "separatorStyle",
  "header", "footer", "empty", "searchPrefix", "searchSuffix", "renderItem", "renderGroup", "onSelect", "onHighlightChange", "onQueryChange", "onCancel", "ref", "children",
]);
const ROW_HEIGHT = 32;
const PAGE = 10;

const isRenders = (value: Value): value is Value & Renders => isHandler(value);
const isListRef = (value: Value): value is Value & ListRef => isHandler(fieldsOf(value).scrollToIndex);
const wordsOf = (value: Value): string | null => isWords(value) ? String(value) : null;

const entriesOf = (items: Value): Entry[] => !isList(items) ? [] : items.map((item) => {
  const given = fieldsOf(item);
  return { id: String(given.id), label: String(given.label), group: wordsOf(given.group), disabled: given.disabled === true, checked: given.checked === true, given };
});

const rowsOf = (entries: readonly Entry[], separated: boolean): Row[] => entries.flatMap(({ id, group }, index): Row[] => {
  const row = { key: `item ${id}`, item: index };
  if (index > 0 && entries[index - 1]!.group === group) return [row];
  return [...(separated && index > 0 ? [{ key: `line ${id}`, line: true as const }] : []), ...(group === null ? [] : [{ key: `group ${group} ${id}`, header: group }]), row];
});

let ids = 0;

function command(kit: MenuKit, props: PageProps): Value {
  const { seam, element, prop, insert, spread, events, emit } = kit;
  const { signal, computed, renderEffect, untracked, batch, cleanup } = seam.reactive;
  if (untracked(() => props.searchable) === false) lacks("a command without its search field");
  if (untracked(() => props.filterable) !== false) lacks("a command that filters by itself");

  const root = element("view");
  const own = signal(wordsOf(untracked(() => props.defaultQuery)) ?? "");
  const query = () => wordsOf(props.query) ?? own();
  const entries = computed(() => entriesOf(props.items));
  const rows = computed(() => rowsOf(entries(), props.separator !== false));
  const highlight = signal(-1);
  const made = new Map<number, PageElement>();
  let highlighted: string | null = null;
  let list: ListRef | null = null;
  let scroller: PageElement | null = null;
  let input: PageElement | undefined;
  let lastQuery: string | undefined;

  const enabled = () => untracked(entries).flatMap(({ disabled }, index) => disabled ? [] : index);
  const reveal = (index: number) => {
    const at = untracked(rows).findIndex((row) => "item" in row && row.item === index);
    if (!list || !scroller || at < 0) return;
    const view = scroller.getBoundingClientRect();
    const place = made.get(index)?.getBoundingClientRect();
    if (place && place.top >= view.top - 1 && place.top + place.height <= view.top + view.height + 1) return;
    const isAbove = place ? place.top < view.top : index < Math.min(...made.keys());
    const before = untracked(rows)[at - 1];
    list.scrollToIndex({ index: isAbove && before && "header" in before ? at - 1 : at, viewPosition: isAbove ? 0 : 1, animated: false });
  };
  const light = (index: number, shows: boolean) => {
    const id = untracked(entries)[index]?.id ?? null;
    const isNew = highlighted !== id;
    highlighted = id;
    batch(() => highlight.set(index));
    if (isNew) emit(root, props, "onHighlightChange", { highlighted: id });
    if (shows && index >= 0) reveal(index);
  };
  const choose = (index: number) => {
    const entry = untracked(entries)[index];
    if (entry && !entry.disabled) emit(root, props, "onSelect", { id: entry.id });
  };
  const edited = (text: string) => {
    if (untracked(() => props.query) == null) batch(() => own.set(text));
    emit(root, props, "onQueryChange", { query: text });
  };
  const move = (step: Step) => {
    const height = made.get(untracked(highlight))?.offsetHeight || ROW_HEIGHT;
    const next = stepAmong(enabled(), untracked(highlight), step, Math.max(1, Math.floor((scroller?.clientHeight ?? PAGE * height) / height)));
    if (next !== undefined) light(next, true);
  };
  renderEffect(() => {
    const now = query();
    entries();
    untracked(() => {
      const first = lastQuery === undefined;
      const typed = lastQuery !== now;
      lastQuery = now;
      const kept = typed ? -1 : entries().findIndex(({ id, disabled }) => id === highlighted && !disabled);
      const next = kept >= 0 ? kept : enabled()[0] ?? -1;
      light(next, !first && (typed || next !== highlight()));
    });
  });

  const keys = (event: PageEvent): boolean => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    if (event.key === "Enter") return event.repeat;
    if (event.key === "Escape") {
      if (event.repeat) return true;
      if (untracked(query) !== "") edited("");
      else emit(root, props, "onCancel", {});
      return true;
    }
    const step = event.key === "Home" || event.key === "End" ? undefined : stepOf(event.key);
    if (step) move(step);
    return step !== undefined;
  };

  const drawn = (target: PageElement, name: string, entry: () => Values, title: () => string) => {
    const shown = computed(() => JSON.stringify(entry()));
    insert(target, () => {
      const render = props[name];
      if (!isRenders(render)) return computed(title);
      shown();
      const holder = element("view");
      prop(holder, "style", { flex: "1 1 auto", minWidth: 0 });
      insert(holder, untracked(() => render(entry())));
      return holder;
    });
  };
  const looks = (target: PageElement, name: string) => {
    renderEffect(() => prop(target, "class", props[`${name}Class`]));
    renderEffect(() => prop(target, "style", props[`${name}Style`]));
  };
  const line = (): PageElement => {
    const target = element("view");
    prop(target, "accessibilityElementsHidden", true);
    looks(target, "separator");
    return target;
  };
  const header = (heading: () => string): PageElement => {
    const target = element("view");
    prop(target, "role", "header");
    prop(target, "focusable", false);
    looks(target, "group");
    drawn(target, "renderGroup", () => ({ heading: heading() }), heading);
    return target;
  };
  const option = (index: () => number): PageElement => {
    const entry = () => entries()[index()];
    const row = element("view");
    let downed = false;
    row.id = `pg-command-${++ids}`;
    prop(row, "role", "option");
    prop(row, "focusable", false);
    looks(row, "item");
    renderEffect(() => prop(row, "accessibilityLabel", entry()?.label));
    renderEffect(() => prop(row, "disabled", entry()?.disabled === true));
    renderEffect(() => prop(row, "accessibilityState", { disabled: entry()?.disabled, checked: entry()?.checked || undefined }));
    renderEffect(() => {
      const isLit = highlight() === index();
      attribute(row, "data-focus", isLit);
      const field = input;
      if (!isLit || !field) return;
      attribute(field, "aria-activedescendant", row.id);
      cleanup(() => { if (field.getAttribute("aria-activedescendant") === row.id) attribute(field, "aria-activedescendant", false); });
    });
    followMouse(kit, row, () => {
      const at = untracked(index);
      if (!untracked(entry)?.disabled && untracked(highlight) !== at) light(at, false);
    });
    events.listen(row, "onPressDown", kit.handler(() => {
      if (touch()) return;
      downed = true;
      choose(untracked(index));
    }));
    events.listen(row, "onPress", kit.handler(() => {
      if (!downed) choose(untracked(index));
      downed = false;
    }));
    renderEffect(() => {
      const at = index();
      made.set(at, row);
      cleanup(() => { if (made.get(at) === row) made.delete(at); });
    });
    drawn(row, "renderItem", () => entry()?.given ?? {}, () => entry()?.label ?? "");
    return row;
  };
  const row = (item: Value): Value => {
    const at = computed(() => fieldsOf(isReader(item) ? item() : null));
    const kind = computed(() => "header" in at() ? "header" : "line" in at() ? "line" : "item");
    return () => {
      const shown = kind();
      return untracked(() => shown === "header" ? header(() => String(at().header ?? "")) : shown === "line" ? line() : option(() => Number(at().item ?? -1)));
    };
  };

  const bar = element("view");
  looks(bar, "searchBar");
  const field = element("input");
  spread(field, {
    get value() { return query(); },
    get placeholder() { return props.placeholder; },
    get autoFocus() { return props.autoFocus; },
    get accessibilityLabel() { return props.searchAccessibilityLabel ?? props.accessibilityLabel; },
    get class() { return props.searchClass; },
    get style() { return props.searchStyle; },
    submitBehavior: "submit",
    onChange: (event: Value) => edited(String(fieldsOf(event).text ?? "")),
    onSubmit: () => choose(untracked(highlight)),
    ref: (ref: Value) => { if (isRef(ref)) input = elementOf(ref); },
  });
  insert(bar, computed(() => props.searchPrefix));
  bar.appendChild(field);
  insert(bar, computed(() => props.searchSuffix));

  const view = kit.make("scroll", "div", "pg-s pg-menu");
  scroller = view;
  view.id = `pg-command-${++ids}`;
  prop(view, "role", "listbox");
  renderEffect(() => prop(view, "accessibilityLabel", props.accessibilityLabel));
  renderEffect(() => prop(view, "accessibilityState", { busy: props.loading === true }));
  looks(view, "list");
  const listProps: PageProps = {
    get each() { return rows(); },
    viewport: "parent",
    estimatedItemSize: ROW_HEIGHT,
    keyExtractor: (item: Value) => fieldsOf(item).key,
    children: row,
    ref: (ref: Value) => { if (isListRef(ref)) list = ref; },
  };
  insert(view, pageComponent("List")!(listProps, () => null));
  if (input) attribute(input, "aria-controls", view.id);

  spread(root, without(props, OWN));
  prop(root, "captureKeys", ["escape"]);
  cleanup(events.keys(root, keys));
  const none = computed(() => entries().length === 0 && props.loading !== true);
  insert(root, computed(() => props.header));
  root.appendChild(bar);
  root.appendChild(view);
  insert(root, () => none() ? props.empty : null);
  insert(root, computed(() => props.footer));

  const ref = Object.assign(kit.ref(root), {
    focus: () => field.$page!.ref?.focus(),
    highlight(id: string) {
      const index = untracked(entries).findIndex((entry) => entry.id === id && !entry.disabled);
      if (index >= 0) light(index, true);
    },
    matchedCount: () => untracked(entries).length,
  });
  const given = untracked(() => props.ref);
  if (isHandler(given)) untracked(() => seam.engine.isSignal(given) && isSettable(given) ? given.set(ref) : given(ref));
  return root;
}

export function defineCommand(kit: MenuKit): void {
  definePageComponent("Command", (props) => command(kit, props));
}
