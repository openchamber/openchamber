import { effect, signal, Text, View } from "nsh";
import type { ScrollRef, ViewRef, ViewStyle } from "nsh";

import { matchesFuzzyQuery } from "@/lib/search/fuzzySearch";
import { findSnippetByTrigger, isValidSnippetName } from "@/lib/snippetNames";
import { useUIStore } from "@/stores/useUIStore";
import type { Snippet } from "@/types/snippet";
import { t } from "../lib/i18n";
import { AutocompleteRowDetail, autocompleteRowHeight, autocompleteRowText } from "./autocomplete-row-parts";
import { cx } from "./class-names";
import { FLOATING_SHADOW } from "./elevation";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { animateHeightOn } from "./size-morph";
import { scaled, textLine } from "./root-size";

export type SnippetAutocompleteHandle = { takesTab: () => boolean; handleKeyDown: (key: string) => boolean };

export type SnippetQuickCreateRequest = { name?: string; content: string; onSaved?: (name: string) => void };

export type SnippetAutocompleteProps = {
  searchQuery: string;
  onSnippetSelect: (snippet: Snippet, trigger: string) => void;
  onClose: () => void;
  style?: ViewStyle;
  maxHeight?: number;
  draftText?: string;
  onDraftSaved?: (typedName: string) => void;
  ref?: (handle: SnippetAutocompleteHandle) => void;
  snippets?: readonly Snippet[];
  loadSnippets?: () => void;
  openQuickCreate?: (request: SnippetQuickCreateRequest) => void;
  mobileMaxHeight?: number;
  testID?: string;
};

const NO_ROW = -1;

type PickerAction = { id: string; label: string; icon: IconName; run: () => void };

const listPadding = () => scaled(4);

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const snippetPreview = (snippet: Snippet): string => (snippet.description || snippet.content).replace(/\s+/g, " ").trim().slice(0, 120);

export function SnippetAutocomplete(props: SnippetAutocompleteProps) {
  const selectedIndex = signal(NO_ROW);
  const arrowChose = signal(false);
  let scroller: ScrollRef | undefined;
  let scrollY = 0;
  let viewport = 0;
  props.loadSnippets?.();

  const mobile = () => useUIStore((state) => state.isMobile);
  const label = () => autocompleteRowText(mobile());
  const query = () => props.searchQuery.trim();
  const snippets = () => props.snippets ?? [];

  const filteredSnippets = () => {
    const q = query();
    const matches = q.length
      ? snippets().filter((snippet) => matchesFuzzyQuery(snippet.name, q) || snippet.aliases.some((alias) => matchesFuzzyQuery(alias, q)))
      : snippets();
    return [...matches].sort((a, b) => {
      if (a.source === "project" && b.source !== "project") return -1;
      if (a.source !== "project" && b.source === "project") return 1;
      return a.name.localeCompare(b.name);
    });
  };

  const actions = (): PickerAction[] => {
    const create = (request: SnippetQuickCreateRequest) => () => {
      props.openQuickCreate?.(request);
      props.onClose();
    };
    const q = query();
    const typedName = isValidSnippetName(q) && !findSnippetByTrigger(snippets(), q) ? q : null;
    if (!typedName) return [{ id: "new", label: t("chat.snippetAutocomplete.action.addNew"), icon: "add", run: create({ content: "" }) }];
    const typedActions: PickerAction[] = [];
    const draft = props.draftText?.trim() ?? "";
    if (draft) {
      typedActions.push({
        id: "save-draft",
        label: t("chat.snippetAutocomplete.action.saveDraft", { name: typedName }),
        icon: "save-3",
        run: create({ name: typedName, content: draft, onSaved: props.onDraftSaved ? () => props.onDraftSaved?.(typedName) : undefined }),
      });
    }
    typedActions.push({ id: "create", label: t("chat.snippetAutocomplete.action.create", { name: typedName }), icon: "add", run: create({ name: typedName, content: "" }) });
    return typedActions;
  };

  effect(() => {
    const first = filteredSnippets().length ? actions().length : NO_ROW;
    arrowChose.set(false);
    selectedIndex.set(first);
  });
  const pointAt = (index: number) => {
    arrowChose.set(false);
    selectedIndex.set(index);
  };

  effect(() => {
    const top = listPadding() + selectedIndex() * autocompleteRowHeight(mobile());
    const bottom = top + autocompleteRowHeight(mobile());
    if (selectedIndex() === NO_ROW || !scroller || viewport === 0) return;
    if (top < scrollY) scroller.scrollTo({ y: top - listPadding(), animated: false });
    else if (bottom > scrollY + viewport) scroller.scrollTo({ y: bottom + listPadding() - viewport, animated: false });
  });

  const chooseSnippet = (snippet: Snippet) => {
    const q = query();
    props.onSnippetSelect(snippet, snippet.aliases.includes(q) ? q : snippet.name);
  };

  props.ref?.({
    takesTab: () => {
      const index = selectedIndex();
      const count = actions().length;
      return index >= count ? filteredSnippets()[index - count] !== undefined : index !== NO_ROW && arrowChose();
    },
    handleKeyDown: (key: string) => {
      if (key === "Escape") {
        props.onClose();
        return true;
      }
      const currentActions = actions();
      const currentSnippets = filteredSnippets();
      const itemCount = currentActions.length + currentSnippets.length;
      const index = selectedIndex();
      if (key === "ArrowDown") {
        arrowChose.set(true);
        selectedIndex.set((index + 1) % itemCount);
        return true;
      }
      if (key === "ArrowUp") {
        arrowChose.set(true);
        selectedIndex.set(index <= 0 ? itemCount - 1 : index - 1);
        return true;
      }
      if (key !== "Enter" && key !== "Tab") return false;
      const snippet = currentSnippets[index - currentActions.length];
      if (snippet) {
        chooseSnippet(snippet);
        return true;
      }
      const action = currentActions[index];
      if (action && arrowChose()) {
        action.run();
        return true;
      }
      props.onClose();
      return false;
    },
  });

  let popup: ViewRef | undefined;
  animateHeightOn(() => `${actions().length} ${filteredSnippets().length}`, () => popup);
  const maxHeight = () => props.style?.maxHeight === undefined ? props.mobileMaxHeight ?? props.maxHeight : undefined;
  const rows = () => {
    const currentActions = actions();
    const currentSnippets = filteredSnippets();
    return (
      <>
            {currentActions.map((action, index) => (
              <View
                testID={part(props.testID, `action-${action.id}`)}
                role="button"
                focusable={false}
                accessibilityState={{ selected: selectedIndex() === index }}
                onPress={action.run}
                onMouseEnter={() => pointAt(index)}
                class={cx("min-w-0 flex-row items-center gap-2 rounded-lg px-2 py-1.5", selectedIndex() === index ? "bg-interactive-selection" : null)}
              >
                <Icon name={action.icon} class="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <Text class={cx(label(), "truncate text-muted-foreground")}>{action.label}</Text>
              </View>
            ))}
            {currentSnippets.length ? currentSnippets.map((snippet, index) => {
              const itemIndex = currentActions.length + index;
              return (
                <View
                  testID={part(props.testID, `snippet-${index}`)}
                  role="button"
                  focusable={false}
                  accessibilityState={{ selected: itemIndex === selectedIndex() }}
                  onPress={() => chooseSnippet(snippet)}
                  onMouseEnter={() => pointAt(itemIndex)}
                  class={cx("flex-row items-center gap-2 rounded-lg px-2 py-1.5", label(), itemIndex === selectedIndex() ? "bg-interactive-selection" : null)}
                >
                  <Text class={cx(label(), "max-w-[60%] shrink-0 truncate font-semibold")}>{`#${snippet.name}`}</Text>
                  <AutocompleteRowDetail scope={snippet.source === "project" ? "project" : "user"} description={snippetPreview(snippet)} />
                </View>
              );
            }) : (
              <Text testID={part(props.testID, "empty")} class={cx(label(), "px-2 py-1.5 text-muted-foreground")}>{t("chat.snippetAutocomplete.empty")}</Text>
            )}
      </>
    );
  };

  return (
      <View
        ref={(ref) => { popup = ref; }}
        testID={props.testID}
        role="list"
        class={cx(
          props.style?.left === undefined && "start-0",
          "absolute bottom-full z-[100] mb-2 w-full min-w-0 max-w-[420px] max-h-64 flex-col rounded-xl bg-oc-glass-popover backdrop-blur-[22px] dark:backdrop-blur-[26px]",
          FLOATING_SHADOW,
        )}
        style={maxHeight() === undefined ? props.style : { ...props.style, maxHeight: maxHeight() }}
      >
        <View class="min-h-0 shrink" onLayout={(event) => { viewport = event.bounds.size.height; }}>
          <ScrollableOverlay
            preventOverscroll
            ref={(ref) => { scroller = ref; }}
            onScroll={(event) => {
              scrollY = event.offset.y;
              viewport = event.size.height;
            }}
            outerClass="shrink"
            fillContainer={false}
            class="min-h-0 shrink"
            contentClass="p-1"
          >
            {rows}
          </ScrollableOverlay>
        </View>
        {mobile() ? null : (
          <Text testID={part(props.testID, "footer")} class="border-t border-border px-3 py-1.5 text-[12.5px] leading-[18px] text-muted-foreground">
            {t("chat.snippetAutocomplete.footer")}
          </Text>
        )}
      </View>
  );
}
