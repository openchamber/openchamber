import { batch, cleanup, computed, effect, keymap, reduceMotion, signal, Text, untracked, View } from "nsh";
import type { InputRef, ScrollRef, ViewRef } from "nsh";
import { Input as NativeInput } from "nsh/base";

import { assistantTextSegments } from "@/lib/messages/messageText";
import type { Part } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";

import { translate as t } from "../lib/i18n";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { FLOATING_SHADOW } from "./elevation";
import { Icon } from "./icon";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { chatColumnWidth } from "./chat-column-width";
import { scaled, textLine } from "./root-size";

type PromptEntry = { turnId: string; preview: string };

export type PromptNavigatorRailProps = {
  sessionId: string;
  directory?: string;
  turnIds: string[];
  previewsByTurnId: Map<string, Part[]>;
  activeTurnId: string | null;
  onSelectTurn: (turnId: string) => void;
  canLoadEarlier: boolean;
  isLoadingOlder: boolean;
  onLoadEarlier: () => void;
  pinned?: boolean;
  retainSessionHistory?: (target: { directory: string; sessionID: string }, reason: "browsing") => () => void;
  getMessagePreview?: (parts: Part[], maxLength: number, translate: typeof t) => string;
  filterPromptEntries?: (entries: PromptEntry[], parts: Map<string, Part[]>, query: string) => PromptEntry[];
  isPromptNavigatorPanelOpen?: boolean;
  setPromptNavigatorPanelOpen?: (open: boolean) => void;
  defaultPointerOpen?: boolean;
  /** The width of the message column the rail ends at (React's `.oc-prompt-navigator` end inset); the chat width setting's when left out. */
  messageColumnWidth?: number;
  testID?: string;
};

const PREVIEW_LENGTH = 160;
const SEARCH_THRESHOLD = 20;
const SHOW_DELAY = 120;
const HIDE_DELAY = 160;
const rowHeight = () => scaled(12) + textLine(18);
const listPadding = () => scaled(4);
const ROW_TEXT = "truncate text-start text-[12.5px] leading-[18px]";

function plainPreview(parts: Part[]): string {
  const text = assistantTextSegments(parts).join(" ").replaceAll("\n", " ");
  return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH)}…` : text;
}

export function PromptNavigatorRail(props: PromptNavigatorRailProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const label = () => t("chat.promptNavigator.aria");
  const pointerOpen = signal(props.defaultPointerOpen ?? false);
  const query = signal("");
  const highlighted = signal<number | null>(null);
  const composing = signal(false);
  const searchFocused = signal(false);
  const listFocused = signal(false);
  const listRef = signal<ViewRef | null>(null);
  const searchRef = signal<InputRef | null>(null);
  const panelRef = signal<ViewRef | null>(null);
  const activeDescendant = signal<ViewRef | null>(null);
  const rowRefs = new Map<string, ViewRef>();
  const railSize = signal({ width: 0, height: 0 });
  let scroller: ScrollRef | undefined;
  let offset = 0;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let suppressHover = false;

  const keyboardOpen = computed(() => !props.pinned && (props.isPromptNavigatorPanelOpen
    ?? useUIStore((state) => state.isPromptNavigatorPanelOpen)));
  const open = computed(() => pointerOpen() || keyboardOpen());
  const chatWidth = computed(() => props.messageColumnWidth ?? chatColumnWidth());
  const setKeyboardOpen = (value: boolean) => {
    if (props.pinned) return;
    if (props.setPromptNavigatorPanelOpen) props.setPromptNavigatorPanelOpen(value);
    else if (props.isPromptNavigatorPanelOpen === undefined) useUIStore.getState().setPromptNavigatorPanelOpen(value);
  };
  const prompts = computed(() => props.turnIds.map((turnId): PromptEntry => {
    const parts = props.previewsByTurnId.get(turnId) ?? [];
    return { turnId, preview: props.getMessagePreview?.(parts, PREVIEW_LENGTH, t) ?? plainPreview(parts) };
  }));
  const searchShown = computed(() => prompts().length > SEARCH_THRESHOLD);
  const filtered = computed(() => {
    const raw = searchShown() ? query() : "";
    const needle = raw.trim().toLowerCase();
    if (!needle) return prompts();
    return props.filterPromptEntries?.(prompts(), props.previewsByTurnId, raw) ?? prompts().filter(({ turnId }) =>
      assistantTextSegments(props.previewsByTurnId.get(turnId) ?? []).join("\n").toLowerCase().includes(needle));
  });
  const activeIndex = computed(() => filtered().findIndex(({ turnId }) => turnId === props.activeTurnId));
  const currentIndex = () => activeIndex() >= 0 ? activeIndex() : filtered().length - 1;
  const listHeight = computed(() => {
    const height = Math.min(scaled(384), railSize().height) - (searchShown() ? scaled(32) : 0) - (props.canLoadEarlier ? scaled(34) : 0);
    return Math.max(0, Math.min(height, Math.max(1, filtered().length) * rowHeight() + listPadding() * 2));
  });

  const clearTimers = () => {
    clearTimeout(showTimer);
    clearTimeout(hideTimer);
    showTimer = undefined;
    hideTimer = undefined;
  };
  cleanup(clearTimers);
  effect(() => {
    if (props.pinned) return;
    return () => setKeyboardOpen(false);
  });
  effect(() => {
    if (!open() || !props.directory) return;
    return props.retainSessionHistory?.({ directory: props.directory, sessionID: props.sessionId }, "browsing");
  });
  effect(() => {
    if (open()) return;
    scroller = undefined;
    rowRefs.clear();
    batch(() => {
      listRef.set(null);
      searchRef.set(null);
      panelRef.set(null);
      activeDescendant.set(null);
      query.set("");
      highlighted.set(null);
      composing.set(false);
      searchFocused.set(false);
      listFocused.set(false);
    });
  });

  const syncActiveDescendant = () => {
    const index = highlighted();
    const entry = index === null ? undefined : filtered()[index];
    activeDescendant.set(entry ? rowRefs.get(entry.turnId) ?? null : null);
  };
  effect(syncActiveDescendant);

  const scrollTo = (y: number) => {
    offset = Math.max(0, Math.min(y, filtered().length * rowHeight() + listPadding() * 2 - listHeight()));
    scroller?.scrollTo({ y: offset, animated: false });
  };
  let previousFirst: string | undefined;
  let previousCount = 0;
  let previousRows: PromptEntry[] = [];
  effect(() => {
    const next = filtered();
    const first = prompts()[0]?.turnId;
    const count = prompts().length;
    if (previousFirst && first !== previousFirst && count > previousCount) {
      untracked(() => {
        const index = highlighted();
        if (index !== null) {
          const nextIndex = next.findIndex(({ turnId }) => turnId === previousRows[index]?.turnId);
          highlighted.set(nextIndex >= 0 ? nextIndex : next.length ? 0 : null);
        }
        const anchor = next.findIndex(({ turnId }) => turnId === previousRows[0]?.turnId);
        if (open() && anchor > 0) scrollTo(offset + anchor * rowHeight());
      });
    }
    previousFirst = first;
    previousCount = count;
    previousRows = next;
  });

  const close = () => {
    clearTimers();
    batch(() => {
      pointerOpen.set(false);
      highlighted.set(null);
      setKeyboardOpen(false);
    });
  };
  const selectCurrent = (index = highlighted() ?? currentIndex()) => {
    const entry = filtered()[index];
    if (!entry) return;
    props.onSelectTurn(entry.turnId);
    suppressHover = true;
    close();
  };
  const moveHighlight = (index: number) => {
    if (!filtered().length) return;
    const next = Math.max(0, Math.min(filtered().length - 1, index));
    highlighted.set(next);
    const top = listPadding() + next * rowHeight();
    if (top < offset) scrollTo(top);
    else if (top + rowHeight() > offset + listHeight()) scrollTo(top + rowHeight() - listHeight());
  };
  const step = (delta: number) => moveHighlight((highlighted() ?? currentIndex()) + delta);
  const changeQuery = (value: string) => {
    const height = listHeight();
    batch(() => {
      query.set(value);
      highlighted.set(value.trim() && filtered().length ? 0 : null);
    });
    if (listHeight() !== height && !reduceMotion()) {
      panelRef()?.animateLayout({ type: "spring", duration: 294, springDamping: 1 });
    }
  };
  effect(() => {
    if (!keyboardOpen()) return;
    const target = searchShown() ? searchRef() : listRef();
    if (!target) return;
    target.focus();
    untracked(() => highlighted.set(highlighted() ?? currentIndex()));
  });
  effect(() => {
    const search = searchFocused();
    if (!search && !listFocused()) return;
    if (search && composing()) return;
    const navigation = filtered().length > 0;
    const bindings: Record<string, () => void> = {};
    if (search || navigation) bindings.escape = close;
    if (navigation) {
      bindings.up = () => step(-1);
      bindings.down = () => step(1);
      for (const [shortcut, direction] of Object.entries(DROPDOWN_NAVIGATION_KEYS)) {
        bindings[shortcut] = bindings[direction];
      }
      if (!search) {
        bindings.home = () => moveHighlight(0);
        bindings.end = () => moveHighlight(filtered().length - 1);
        bindings.enter = bindings.space = () => selectCurrent();
      }
    }
    return keymap.bind(bindings, { when: "always", forFocus: true, overFocused: true, repeat: true });
  });

  const leave = () => {
    suppressHover = false;
    clearTimers();
    if (pointerOpen() && !keyboardOpen()) {
      hideTimer = setTimeout(() => {
        hideTimer = undefined;
        if (!keyboardOpen()) pointerOpen.set(false);
      }, HIDE_DELAY);
    }
  };
  const enterIndicator = () => {
    if (suppressHover) return;
    clearTimers();
    showTimer = setTimeout(() => {
      showTimer = undefined;
      pointerOpen.set(true);
    }, SHOW_DELAY);
  };

  const renderPanel = () => {
    const initialIndex = untracked(currentIndex);
    let centered = false;
    return (
      <View
        ref={panelRef.set}
        testID={id("panel")}
        class={`relative w-full max-w-80 rounded-xl bg-oc-glass-popover text-surface-elevated-foreground backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`}
        onFocusOut={() => { if (keyboardOpen()) close(); }}
      >
        {searchShown() ? (
          <View class="group relative mx-1 mt-1 h-7 shrink-0">
            <NativeInput
              ref={searchRef.set}
              testID={id("search")}
              role="combobox"
              accessibilityLabel={t("chat.promptNavigator.searchPlaceholder")}
              accessibilityState={{ expanded: true }}
              accessibilityControls={listRef()}
              accessibilityActiveDescendant={activeDescendant()}
              value={query()}
              placeholder={t("chat.promptNavigator.searchPlaceholder")}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              submitBehavior="submit"
              onChange={({ value }) => changeQuery(value)}
              onSubmit={() => { if (!composing()) selectCurrent(); }}
              onCompositionChange={({ composing: active }) => composing.set(active)}
              onFocus={() => searchFocused.set(true)}
              onBlur={() => batch(() => { searchFocused.set(false); composing.set(false); })}
              class={`${FIELD_SURFACE} h-7 w-full min-w-0 pe-2.5 ps-8 text-[13.5px] leading-[20px] placeholder:text-muted-foreground selection:bg-interactive-selection`}
            />
            <FieldEdges radius={7} />
            <Icon name="search" class="pointer-events-none absolute start-2.5 top-[0.4375rem] size-3.5 text-muted-foreground" />
          </View>
        ) : null}
        {props.canLoadEarlier ? (
          <View
            testID={id("load")}
            role="button"
            accessibilityLabel={t("chat.promptNavigator.loadMore")}
            focusable={false}
            class={`group mx-1 mt-1 shrink-0 flex-row items-center gap-1.5 rounded-lg px-2 text-muted-foreground ${props.isLoadingOlder ? "cursor-wait" : ""}`}
            style={{ height: rowHeight() }}
            disabled={props.isLoadingOlder}
            onPress={() => { if (!props.isLoadingOlder) props.onLoadEarlier(); }}
          >
            <Icon
              name={props.isLoadingOlder ? "loader-4" : "arrow-up-s"}
              class={`size-3.5 transition-colors group-hover:text-surface-elevated-foreground ${props.isLoadingOlder ? "animate-spin" : ""}`}
            />
            <Text class={`${ROW_TEXT} transition-colors group-hover:text-surface-elevated-foreground`}>{t("chat.promptNavigator.loadMore")}</Text>
          </View>
        ) : null}
        <View
          ref={listRef.set}
          testID={id("list")}
          role="listbox"
          accessibilityLabel={label()}
          accessibilityActiveDescendant={activeDescendant()}
          focusable
          onFocus={() => listFocused.set(true)}
          onBlur={() => listFocused.set(false)}
          class="w-full min-h-0 overflow-hidden"
          style={{ height: listHeight() }}
          onLayout={({ bounds }) => {
            if (centered || bounds.size.height <= 0 || !scroller) return;
            centered = true;
            scrollTo(listPadding() + initialIndex * rowHeight() - (bounds.size.height - rowHeight()) / 2);
          }}
        >
          <ScrollableOverlay
            ref={(ref) => { scroller = ref; }}
            outerClass="h-full"
            contentClass="p-1"
            disableHorizontal
            onScroll={({ offset: position }) => { offset = position.y; }}
          >
            {filtered().length === 0 ? (
              <Text testID={id("empty-search")} class={`${ROW_TEXT} cursor-default rounded-lg px-2 py-1.5 text-muted-foreground`}>
                {t("chat.promptNavigator.emptySearch")}
              </Text>
            ) : filtered().map(({ turnId, preview }, index) => {
              const active = () => activeIndex() === index;
              const selected = () => highlighted() === index;
              const text = () => preview.trim() || t("chat.timeline.noTextContent");
              return (
                <View
                  testID={id(`row-${turnId}`)}
                  ref={(ref) => { rowRefs.set(turnId, ref); syncActiveDescendant(); }}
                  role="option"
                  accessibilityLabel={text()}
                  accessibilityState={{ selected: selected(), current: active() || undefined }}
                  focusable={false}
                  tooltip={<Text>{active() ? `${t("chat.promptNavigator.currentPrompt")}: ${text()}` : text()}</Text>}
                  class={`shrink-0 cursor-pointer justify-center overflow-hidden rounded-lg px-2 ${active() ? "bg-interactive-selection text-interactive-selection-foreground" : selected() ? "text-surface-elevated-foreground" : "text-oc-title-rest"}`}
                  style={{ height: rowHeight() }}
                  onMouseMove={() => highlighted.set(index)}
                  onPress={() => selectCurrent(index)}
                >
                  <Text class={ROW_TEXT}>{text()}</Text>
                </View>
              );
            })}
          </ScrollableOverlay>
        </View>
      </View>
    );
  };

  const hasPrompts = computed(() => prompts().length > 0);
  const tickCount = computed(() => Math.min(5, prompts().length));
  const currentTick = computed(() =>
    tickCount() <= 1 ? 0 : Math.round(currentIndex() * (tickCount() - 1) / (prompts().length - 1)));
  return () => {
    if (!hasPrompts()) return null;
    return (
      <View
        testID={props.testID}
        role="navigation"
        accessibilityLabel={label()}
        class="absolute inset-3 z-20 items-end antialiased"
        style={{ pointerEvents: "box-none", paddingEnd: Math.max(0, (railSize().width - chatWidth()) / 2) }}
        onLayout={({ bounds }) => railSize.set({ width: bounds.size.width, height: bounds.size.height })}
        onMouseEnter={() => { clearTimeout(hideTimer); hideTimer = undefined; }}
        onMouseLeave={leave}
      >
        {open() ? renderPanel() : (
          <View
            testID={id("indicator")}
            role="button"
            accessibilityLabel={label()}
            accessibilityState={{ expanded: false, hasPopup: true }}
            focusable={false}
            class="items-end gap-[3px] rounded-md bg-background/85 p-1"
            onMouseEnter={enterIndicator}
            onPress={() => { clearTimers(); pointerOpen.set(true); }}
          >
            {Array.from({ length: tickCount() }, (_, tick) => (
              <View
                testID={id(`tick-${tick}`)}
                accessibilityElementsHidden
                class={`h-[1.5px] w-3 rounded-full ${tick === currentTick() ? "bg-muted-foreground" : "bg-muted-foreground/40"}`}
              />
            ))}
          </View>
        )}
      </View>
    );
  };
}
