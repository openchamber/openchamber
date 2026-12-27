import { computed, effect, keymap, signal, untracked } from "nsh";
import type { InputRef } from "nsh";
import type { EditorRef, EditorSearch, EditorSelection } from "nsh/base";

import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { useUIStore } from "@/stores/useUIStore";

import { toNshKeystroke } from "../../ported/components/views/files/view/useFileKeybinds";
import { select } from "../../state/bind";
import { currentMatch, engineReplacement, findMatches, isValidSearch, lineStarts, offsetOf, selectionOf, selectionsOfMatches, stepMatch, unquote } from "./search-matches";
import type { StepDirection } from "./search-matches";

const BAR_TOP = 6;
const SPACE_UNDER_BAR = 4;
const CONTENT_PADDING = 4;
const ROW_MARGIN = 2;
const MAX_QUERY_FROM_SELECTION = 100;

type Options = {
  editor: () => EditorRef | undefined;
  text: () => string;
  enabled: () => boolean;
  compact: () => boolean;
  controlled: () => boolean | undefined;
  active: () => boolean;
  taken?: (keystroke: string) => boolean;
  onOpenChange: (open: boolean) => void;
};

export function createEditorFind(options: Options) {
  const findKeys = select(useUIStore, (state) => toNshKeystroke(getEffectiveShortcutCombo("find_in_file", state.shortcutOverrides)));
  const opened = signal(false);
  const search = signal<EditorSearch>({ query: "" });
  const replacement = signal("");
  const selection = signal<EditorSelection | null>(null);
  const findFocused = signal(false);
  const barHeight = signal(0);
  let field: InputRef | undefined;

  const visible = computed(() => options.enabled() && (options.controlled() ?? opened()));
  const shownText = () => options.text().replace(/\r\n/g, "\n");
  const text = computed(() => (visible() ? shownText() : ""));
  const starts = computed(() => lineStarts(text()));
  const matches = computed(() => (visible() ? findMatches(text(), search()) : []));
  const count = computed(() => {
    const total = matches().length;
    if (total === 0) return "";
    const at = selection();
    const current = at ? currentMatch(matches(), offsetOf(starts(), at.anchor), offsetOf(starts(), at.head)) : 0;
    return `${current + 1}/${total}`;
  });
  const engineSearch = computed(() => {
    if (!visible()) return null;
    const current = search();
    return current.regex ? current : { ...current, query: unquote(current.query) };
  });

  const space = computed(() => (visible() && barHeight() > 0 ? Math.ceil(BAR_TOP + barHeight()) + SPACE_UNDER_BAR : 0));

  const selectQuery = () => field?.setSelection(0, untracked(search).query.length);
  const focusField = () => {
    field?.focus();
    selectQuery();
  };
  const queryFromSelection = async (stopped: () => boolean) => {
    const view = options.editor();
    if (!view) return;
    const { query } = untracked(search);
    const [selections, selected] = await Promise.all([view.selections(), view.selectedText()]);
    if (stopped()) return;
    selection.set(selections.at(-1) ?? null);
    if (untracked(search).query !== query || !selected || selected.length > MAX_QUERY_FROM_SELECTION) return;
    search.set({ ...untracked(search), query: selected.replace(/\n/g, "\\n") });
    requestAnimationFrame(() => { if (!stopped()) selectQuery(); });
  };
  effect(() => {
    if (!visible()) return;
    if (untracked(options.compact)) search.set({ query: untracked(search).query });
    let stopped = false;
    const timer = setTimeout(focusField, 0);
    void untracked(() => queryFromSelection(() => stopped));
    return () => {
      stopped = true;
      clearTimeout(timer);
      field = undefined;
      findFocused.set(false);
      barHeight.set(0);
    };
  });

  const open = () => {
    if (untracked(visible)) {
      if (untracked(findFocused)) return;
      focusField();
      void queryFromSelection(() => !untracked(visible));
      return;
    }
    opened.set(true);
    options.onOpenChange(true);
  };
  const close = () => {
    opened.set(false);
    options.onOpenChange(false);
    options.editor()?.focus();
  };
  const revealUnderBar = async () => {
    const view = options.editor();
    if (!view || !untracked(visible)) return;
    const current = (await view.selections()).at(-1);
    if (!current) return;
    const [[row], shown] = await Promise.all([view.rangeBounds({ start: current.anchor, end: current.head }), view.scrollOffset()]);
    const hidden = row ? untracked(space) - SPACE_UNDER_BAR + ROW_MARGIN - row.bounds.origin.y : 0;
    if (hidden > 0) view.setScrollOffset({ x: shown.x, y: Math.max(0, shown.y - hidden) });
  };
  const afterReveal = () => requestAnimationFrame(() => requestAnimationFrame(() => { void revealUnderBar(); }));
  const step = (direction: StepDirection) => untracked(() => {
    if (!isValidSearch(search())) {
      open();
      return;
    }
    const shown = visible();
    const lines = shown ? starts() : lineStarts(shownText());
    const at = selection();
    const found = stepMatch(shown ? matches() : findMatches(shownText(), search()), at ? offsetOf(lines, at.anchor) : 0, at ? offsetOf(lines, at.head) : 0, direction);
    if (!found) return;
    const next = selectionOf(lines, found);
    selection.set(next);
    options.editor()?.setSelections([next]);
    afterReveal();
    if (findFocused()) selectQuery();
  });
  effect(() => {
    if (!options.active() || !options.enabled()) return;
    const bound: (() => void)[] = [];
    const bind = (keys: string, run: () => void, repeat = false) => bound.push(keymap.bind(keys, run, { forFocus: true, overFocused: true, when: "always", repeat }));
    const openKeys = findKeys();
    if (openKeys && !options.taken?.(openKeys)) {
      try {
        bind(openKeys, open);
      } catch {
        bound.length = 0;
      }
    }
    for (const keys of ["f3", "mod+g"]) {
      bind(keys, () => step("next"), true);
      bind(`shift+${keys}`, () => step("previous"), true);
    }
    if (visible() && !options.taken?.("escape")) bind("escape", close);
    return () => bound.forEach((remove) => remove());
  });

  let shownSpace = 0;
  effect(() => {
    const next = space();
    const moved = (next || CONTENT_PADDING) - (shownSpace || CONTENT_PADDING);
    shownSpace = next;
    const view = options.editor();
    if (!moved || !view) return;
    void view.scrollOffset().then(({ x, y }) => {
      if (y > 0) requestAnimationFrame(() => view.setScrollOffset({ x, y: moved > 0 && y < moved ? 0 : y + moved }));
    });
  });

  return {
    openKeys: findKeys, visible, search, replacement, count, engineSearch, space, findFocused, barHeight, step, open, close,
    setField: (next: InputRef) => { field = next; },
    selected: (selections: readonly EditorSelection[]) => selection.set(selections.at(-1) ?? null),
    selectAll: () => {
      const selections = selectionsOfMatches(untracked(starts), untracked(matches));
      if (selections) options.editor()?.setSelections(selections);
    },
    replace: () => {
      options.editor()?.replace(engineReplacement(untracked(search), untracked(replacement)));
      afterReveal();
    },
    replaceAll: () => { void options.editor()?.replaceAll(engineReplacement(untracked(search), untracked(replacement))); },
  };
}
