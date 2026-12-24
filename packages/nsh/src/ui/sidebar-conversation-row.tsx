import { computed, effect, signal, Text, View } from "nsh";

import type { ConversationResultContext } from "@/components/search/conversationResultContext";
import type { SearchResultSection } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { ConversationResult } from "@/hooks/useConversationSearch";
import type { MessageSearchRole } from "@/lib/messageSearch";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { OmniAuthor, OmniSearchIn } from "@/lib/search/omniQuery";
import { isChatCoveredByPage, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { ConversationResultRow } from "./conversation-result-row";
import { Icon } from "./icon";
import { MatchHighlight } from "./match-highlight/match-highlight";
import type { MatchSegment } from "./match-highlight/match-highlight.states";
import { RowMarkTooltip } from "./row-mark-tooltip";
import { TimelineProjectIcon } from "./session-timeline-row-body";

export type SidebarSearchPresentation = {
  query: string;
  author: OmniAuthor;
  searchIn?: OmniSearchIn;
  loadMore: (section: SearchResultSection) => void;
  showMore: (section: SearchResultSection) => void;
};

export type SidebarMessageHit = { id: string; role: MessageSearchRole; segments: ReadonlyArray<MatchSegment> };

export type SidebarMessageMatchesState =
  | { status: "idle" | "too-short" | "unavailable" }
  | { status: "loading" | "error"; hits: SidebarMessageHit[] }
  | { status: "ready"; hits: SidebarMessageHit[]; next: string | null; loadingMore: boolean; pageError?: boolean };

export type SidebarMessageMatches = { state: SidebarMessageMatchesState; loadMore: () => void };

export type SidebarMessageMatchesRequest = {
  sessionId: string;
  query: string;
  role: MessageSearchRole | null;
  lifecycle: "all";
  limit: 20;
};

function SidebarMessageMatchesList(props: {
  result: ConversationResult;
  matches: SidebarMessageMatches;
  role: MessageSearchRole | null;
  mobile: boolean;
  onOpen: (messageId: string) => void;
  testID?: string;
}) {
  // Read once: the list's matches live as long as the list, as React's keyed SidebarMessageMatches does.
  const matches = props.matches;
  const state = () => matches.state;
  const excerptId = computed(() => props.result.excerpt?.messageId);
  const role = computed(() => props.role);
  const hits = computed(() => {
    const current = state();
    const shownAbove = excerptId();
    const only = role();
    return "hits" in current ? current.hits.filter((hit) => hit.id !== shownAbove && (!only || hit.role === only)) : [];
  });
  const statusText = () => {
    const current = state();
    if (current.status === "loading") return t("search.omni.status.searching");
    if (current.status === "error" || (current.status === "ready" && current.pageError)) return t("search.omni.status.error");
    if (current.status === "unavailable") return t("search.omni.status.unsupported");
    if (current.status === "too-short") return t("search.omni.status.tooShort");
    return null;
  };
  const more = () => {
    const current = state();
    return current.status === "ready" && current.next ? current : null;
  };
  return (
    <View testID={props.testID} class="ms-3 flex-col">
      {hits().map((hit) => (
        <View
          testID={props.testID ? `${props.testID}-hit-${hit.id}` : undefined}
          role="button"
          class={`w-full items-start text-muted-foreground hover:text-foreground ${props.mobile ? "min-h-11 justify-center" : "py-1"}`}
          onPress={() => props.onOpen(hit.id)}
        >
          {/* React's hit button sets no type class, so its text takes the page's 16/24 line. */}
          <Text class="w-full truncate whitespace-nowrap text-start text-[16px] leading-[24px]" style={{ writingDirection: "auto" }}>
            <MatchHighlight segments={hit.segments} />
          </Text>
        </View>
      ))}
      {more() ? (
        <Button
          testID={props.testID ? `${props.testID}-more` : undefined}
          variant="link"
          size="xs"
          class="self-start"
          onPress={() => matches.loadMore()}
          disabled={more()?.loadingMore === true}
          label={t("search.omni.result.loadMore")}
        />
      ) : null}
      {statusText() ? (
        <Text testID={props.testID ? `${props.testID}-status` : undefined} accessibilityLiveRegion="polite" class="text-[16px] leading-[24px]">{statusText()}</Text>
      ) : null}
    </View>
  );
}

export function SidebarSearchMore(props: { onLoadMore?: () => void; mobile?: boolean; testID?: string }) {
  return (
    <Button
      testID={props.testID}
      variant="link"
      size={props.mobile ? "default" : "xs"}
      class={props.mobile ? "min-h-11 self-start" : "self-start"}
      onPress={() => props.onLoadMore?.()}
      label={t("search.omni.result.loadMore")}
    />
  );
}

export function SidebarSearchArchivedCaption(props: { testID?: string }) {
  return (
    <View testID={props.testID} class="px-2 py-1">
      <Text class="text-[13.5px] leading-[20px] font-medium text-muted-foreground">{t("search.omni.result.archivedTag")}</Text>
    </View>
  );
}

export function SidebarSearchShowMore(props: {
  section: SearchResultSection;
  hidden: number;
  onShow?: (section: SearchResultSection) => void;
  mobile?: boolean;
  testID?: string;
}) {
  return (
    <Button
      testID={props.testID}
      variant="link"
      size={props.mobile ? "default" : "xs"}
      class={props.mobile ? "min-h-11 self-start" : "self-start"}
      onPress={() => props.onShow?.(props.section)}
      label={t("search.omni.result.showArchived", { count: props.hidden })}
    />
  );
}

function ResultLocationMark(props: { context: ConversationResultContext }) {
  return () => {
    const { project, folderLabel } = props.context;
    if (project) return <TimelineProjectIcon project={project} label={project.label} />;
    if (folderLabel) {
      return (
        <RowMarkTooltip label={folderLabel}>
          <View role="image" accessibilityLabel={folderLabel} class="size-3 shrink-0 items-center justify-center">
            <Icon name="folder" class="size-3 text-muted-foreground" />
          </View>
        </RowMarkTooltip>
      );
    }
    return (
      <View role="image" accessibilityLabel={t("sessions.sidebar.activity.chatsTitle")} class="size-3 shrink-0 items-center justify-center">
        <Icon name="chat-4" class="size-3 text-muted-foreground" />
      </View>
    );
  };
}

export type SidebarConversationRowProps = {
  result: ConversationResult;
  context: ConversationResultContext;
  mobile?: boolean;
  search?: SidebarSearchPresentation;
  onOpened?: () => void;
  isVSCodeRuntime?: boolean;
  formatAge?: (updatedAt: number) => string;
  excerptSegments?: readonly MatchSegment[];
  openSession?: (sessionId: string, messageId: string | null) => void;
  messageMatches?: (request: SidebarMessageMatchesRequest) => SidebarMessageMatches;
  testID?: string;
};

const IDLE_MATCHES: SidebarMessageMatches = { state: { status: "idle" }, loadMore: () => undefined };

export function SidebarConversationRow(props: SidebarConversationRowProps) {
  const expandedKey = signal<string | null>(null);
  const isCurrent = select(useSessionUIStore, (state) => state.currentSessionId === props.result.sessionId);
  const coveredByPage = select(useUIStore, (state) => isChatCoveredByPage(state));
  const messageSearchEnabled = select(useUIStore, (state) => state.messageSearchEnabled);
  const selected = () => isCurrent() && !coveredByPage();
  const author = () => props.search?.author ?? "any";
  const query = () => props.search?.query ?? "";
  const role = (): MessageSearchRole | null => {
    const current = author();
    return current === "user" || current === "assistant" ? current : null;
  };
  const contentAvailable = () => messageSearchEnabled() && props.search?.searchIn !== "titles" && props.isVSCodeRuntime !== true;
  const expansionKey = () => JSON.stringify([props.result.sessionId, query(), role(), props.search?.searchIn, contentAvailable(), getRuntimeKey()]);
  const showMatches = computed(() => contentAvailable() && Boolean(query().trim()) && expandedKey() === expansionKey());
  const excerptAllowed = () => contentAvailable() && (!props.result.excerpt || !role() || props.result.excerpt.role === role());
  const visibleResult = (): ConversationResult => (excerptAllowed() ? props.result : { ...props.result, excerpt: null, moreMatches: 0 });
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);

  effect(() => {
    const current = expandedKey();
    const scope = expansionKey();
    if (current !== null && current !== scope) expandedKey.set(null);
  });

  const open = (messageId: string | null) => {
    props.openSession?.(props.result.sessionId, messageId);
    props.onOpened?.();
  };

  return (
    <View testID={props.testID} class="flex-col">
      <ConversationResultRow
        testID={part("result")}
        result={visibleResult()}
        excerptSegments={props.excerptSegments}
        mobile={props.mobile === true}
        selected={selected()}
        leading={<ResultLocationMark context={props.context} />}
        age={props.result.updatedAt && props.formatAge ? props.formatAge(props.result.updatedAt) : undefined}
        onOpen={() => open(null)}
        onOpenExcerpt={() => open(props.result.excerpt?.messageId ?? null)}
        onShowMoreMatches={
          visibleResult().moreMatches > 0 && contentAvailable()
            ? () => expandedKey.set(showMatches() ? null : expansionKey())
            : undefined
        }
      />
      {showMatches() ? (
        <SidebarMessageMatchesList
          testID={part("matches")}
          result={visibleResult()}
          matches={props.messageMatches?.({ sessionId: props.result.sessionId, query: query(), role: role(), lifecycle: "all", limit: 20 }) ?? IDLE_MATCHES}
          role={role()}
          mobile={props.mobile === true}
          onOpen={(messageId) => open(messageId)}
        />
      ) : null}
    </View>
  );
}
