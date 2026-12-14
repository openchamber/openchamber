import { computed, effect, keymap, resource, signal, Text, untracked, View } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";

import type { MatchLocator, MatchPlace, SearchTarget } from "@/components/chat/search/searchMatchNavigation";
import type { MessageSearchHit } from "@/lib/messageSearch";

import { t } from "../lib/i18n";
import { trace } from "../testbuild/trace";
import { Button } from "./button";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Tooltip } from "./tooltip";

type SearchHit = Pick<MessageSearchHit, "id" | "matchCount">;
type Ready = { status: "ready"; hits: readonly SearchHit[]; terms: readonly string[] };
type SearchResult = Ready | { status: "too-short" | "error" | "unavailable" };
type SearchState = SearchResult | { status: "idle" | "loading" };

type SearchMatchRequest = {
  sessionId: string;
  target: SearchTarget;
  terms: readonly string[];
  place: MatchPlace;
  takeViewport: () => void;
  onShown: (locator: MatchLocator) => void;
  onNotFound: () => void;
  onInterrupted: () => void;
};

type SearchScrollNode = {
  showSearchMatch: (request: SearchMatchRequest) => () => void;
  paintSearchHighlights: (highlights: {
    messageIds: readonly string[];
    terms: readonly string[];
    current: MatchLocator | null;
  }) => void;
  requestReasoningReveal?: (messageId: string | null) => void;
};

export type ChatSearchBarProps = {
  sessionId: string;
  scrollNode: SearchScrollNode | null;
  focusRequest: number;
  onTakeViewport: () => void;
  onClose: () => void;
  searchResults?: (request: { sessionId: string; query: string; signal: AbortSignal }) => SearchResult | Promise<SearchResult>;
  debouncedQuery?: string;
  onQueryChange?: (query: string) => void;
  initialQuery?: string;
  testID?: string;
};

type Occurrence = { messageId: string; index: number; count: number };
type ShownMatch = { messageId: string; index: number; locator: MatchLocator };

const IDLE = { status: "idle" } as const;
const LOADING = { status: "loading" } as const;
const EMPTY_HIGHLIGHTS = { messageIds: [], terms: [], current: null };
const SURFACE_ELEVATION =
  "shadow-[inset_0_1px_0_0_rgba(255,255,255,0.7),0_0_0_0.5px_rgba(0,0,0,0.14),0_1px_2px_-0.5px_rgba(0,0,0,0.06),0_4px_10px_-2px_rgba(0,0,0,0.07)] dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04),inset_0_0_0_0.5px_rgba(255,255,255,0.08),0_0_0_0.5px_rgba(0,0,0,0.55),0_2px_4px_0_rgba(0,0,0,0.25),0_1px_2px_0_rgba(0,0,0,0.25)]";

function placeFor({ messageId, index, count }: Occurrence, previous: ShownMatch | null): MatchPlace {
  if (previous?.messageId === messageId) {
    if (previous.index === index) return { kind: "shown", index, locator: previous.locator };
    if (Math.abs(previous.index - index) === 1) {
      return { kind: index > previous.index ? "next" : "previous", index, from: previous.locator };
    }
  }
  return { kind: count > 1 && index === count - 1 ? "last" : "index", index };
}

function SearchAction(props: {
  label: string;
  icon: IconName;
  disabled?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Tooltip
      testID={props.testID ? `${props.testID}-tooltip` : undefined}
      triggerClass="shrink-0 flex-row"
      side="bottom"
      sideOffset={6}
      content={<Text>{props.label}</Text>}
    >
      <Button
        testID={props.testID}
        variant="ghost"
        size="icon"
        class="size-6 focus-visible:bg-interactive-hover"
        disabled={props.disabled}
        onPress={props.onPress}
        accessibilityLabel={props.label}
      >
        <Icon name={props.icon} />
      </Button>
    </Tooltip>
  );
}

export function ChatSearchBar(props: ChatSearchBarProps) {
  const query = signal(props.initialQuery ?? "");
  const delayedQuery = signal(query().trim());
  const debouncedQuery = () => props.debouncedQuery?.trim() ?? delayedQuery();
  const inputRef = signal<InputRef | null>(null);
  const focused = signal(false);
  const composing = signal(false);
  const selection = signal<{ search: Ready; index: number } | null>(null);
  const shownLocator = signal<MatchLocator | null>(null);
  let previousSearch: Ready | null = null;
  let shown: ShownMatch | null = null;
  let landing = false;
  let queued = 0;

  effect(() => {
    const text = query();
    if (props.debouncedQuery !== undefined) return;
    const timer = setTimeout(() => delayedQuery.set(text.trim()), 200);
    return () => clearTimeout(timer);
  });

  const source = computed(() => ({
    query: debouncedQuery(),
    sessionId: props.sessionId,
    searchResults: props.searchResults,
  }));
  const result = resource(source, ({ query: text, sessionId, searchResults }, { signal: abort }): SearchState | Promise<SearchState> => {
    if (!text) return IDLE;
    if (!searchResults) return { status: "unavailable" };
    return searchResults({ query: text, sessionId, signal: abort });
  });
  const state = computed<SearchState>(() => {
    if (!debouncedQuery()) return IDLE;
    if (result.loading()) return LOADING;
    if (result.error() !== undefined) return { status: "error" };
    return result() ?? IDLE;
  });
  const ready = computed(() => {
    const next = state();
    return next.status === "ready" ? next : null;
  });
  const occurrences = computed<Occurrence[]>(() => ready()?.hits.flatMap((hit) => {
    const count = Math.max(1, hit.matchCount ?? 1);
    return Array.from({ length: count }, (_, index) => ({ messageId: hit.id, index, count }));
  }) ?? []);

  const current = computed(() => {
    const search = ready();
    const selected = selection();
    return selected && selected.search === search ? selected : { search, index: occurrences().length - 1 };
  });

  const step = (delta: number) => {
    const search = ready();
    const total = occurrences().length;
    if (!search || total === 0) return;
    if (landing) {
      queued += delta;
      return;
    }
    selection.set({ search, index: (current().index + delta + total) % total });
  };

  effect(() => {
    const node = props.scrollNode;
    if (!node) return;
    return () => {
      node.paintSearchHighlights(EMPTY_HIGHLIGHTS);
      node.requestReasoningReveal?.(null);
    };
  });

  effect(() => {
    const node = props.scrollNode;
    const { search, index } = current();
    if (previousSearch !== search) {
      previousSearch = search;
      shown = null;
      queued = 0;
      shownLocator.set(null);
    }
    const occurrence = untracked(occurrences)[index];
    if (!node || !search || !occurrence) return;

    let active = true;
    const place = placeFor(occurrence, shown);
    shown = null;
    landing = true;
    shownLocator.set(null);
    node.requestReasoningReveal?.(null);
    const target = { messageId: occurrence.messageId, reasoning: false };
    const finish = (locator: MatchLocator | null, interrupted: boolean) => {
      if (!active || !landing) return;
      landing = false;
      shown = locator ? { messageId: target.messageId, index: occurrence.index, locator } : null;
      shownLocator.set(locator);
      if (interrupted) queued = 0;
      const direction = Math.sign(queued);
      queued = occurrences().length > 1 ? queued - direction : 0;
      if (direction) step(direction);
    };
    const cancel = untracked(() => node.showSearchMatch({
      sessionId: props.sessionId,
      target,
      terms: search.terms,
      place,
      takeViewport: () => {
        if (active) props.onTakeViewport();
      },
      onShown: (locator) => finish(locator, false),
      onNotFound: () => finish(null, false),
      onInterrupted: () => finish(null, true),
    }));
    return () => {
      active = false;
      landing = false;
      cancel();
    };
  });

  effect(() => {
    const node = props.scrollNode;
    const search = ready();
    const locator = shownLocator();
    node?.paintSearchHighlights(search?.hits.length ? {
      messageIds: search.hits.map((hit) => hit.id),
      terms: search.terms,
      current: locator,
    } : EMPTY_HIGHLIGHTS);
  });

  effect(() => {
    props.focusRequest;
    const input = inputRef();
    input?.focus();
    input?.setSelection(0, untracked(query).length);
    trace("chat-focus", "bar-focus-request", { request: props.focusRequest, input: input !== null && input !== undefined, t: Date.now() });
  });

  effect(() => {
    if (!focused() || composing()) return;
    return keymap.bind({
      enter: () => step(1),
      "shift+enter": () => step(-1),
      escape: () => {
        trace("chat-focus", "bar-escape", { t: Date.now() });
        props.onClose();
      },
    }, { when: "always", forFocus: true, overFocused: true, repeat: true });
  });

  const status = () => {
    switch (state().status) {
      case "ready": {
        const total = occurrences().length;
        return total === 0 ? t("chat.search.noResults") : t("chat.search.position", { current: current().index + 1, total });
      }
      case "loading": return t("chat.search.searching");
      case "too-short": return t("chat.search.tooShort");
      case "error": return t("chat.search.error");
      case "unavailable": return t("chat.search.unavailable");
      case "idle": return "";
    }
  };
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const disabled = () => occurrences().length === 0;

  return (
    <View testID={props.testID} role="search" class={`relative flex-row items-center gap-1 rounded-[9px] border-[1px] border-solid border-border bg-surface-elevated inset-ring-[1px] inset-ring-border py-1 ps-2.5 pe-1 antialiased ${SURFACE_ELEVATION}`}>
      <Icon name="search" class="size-3.5 text-muted-foreground" />
      <Input
        testID={id("query")}
        ref={inputRef.set}
        role="textbox"
        value={query()}
        placeholder={t("chat.search.placeholder")}
        accessibilityLabel={t("chat.search.placeholder")}
        onChange={({ value }) => {
          query.set(value);
          props.onQueryChange?.(value);
        }}
        onFocus={() => {
          trace("chat-focus", "bar-input-focus", { t: Date.now() });
          focused.set(true);
        }}
        onBlur={() => {
          trace("chat-focus", "bar-input-blur", { t: Date.now() });
          focused.set(false);
          composing.set(false);
        }}
        onCompositionChange={({ composing: active }) => composing.set(active)}
        submitBehavior="submit"
        onSubmit={() => step(1)}
        class="h-7 w-48 min-w-0 shrink bg-transparent p-0 text-[12.5px] leading-[18px] text-foreground placeholder:text-muted-foreground"
      />
      <View
        testID={status() ? id("status") : undefined}
        role="summary"
        accessibilityLabel={status() || undefined}
        accessibilityLiveRegion="polite"
        class="min-w-[4.5rem] shrink-0 items-end"
      >
        {status() ? <Text class="whitespace-nowrap text-end text-[12px] leading-[17px] text-muted-foreground">{status()}</Text> : null}
      </View>
      <SearchAction testID={id("previous")} label={t("chat.search.previous")} icon="arrow-up-s" disabled={disabled()} onPress={() => step(-1)} />
      <SearchAction testID={id("next")} label={t("chat.search.next")} icon="arrow-down-s" disabled={disabled()} onPress={() => step(1)} />
      <SearchAction testID={id("close")} label={t("chat.search.close")} icon="close" onPress={() => props.onClose()} />
    </View>
  );
}
