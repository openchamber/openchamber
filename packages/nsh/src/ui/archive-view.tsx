import { Clipboard, computed, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import type { ConversationResultContext } from "@/components/search/conversationResultContext";
import type { ConversationResult, ContentSearchStatus } from "@/hooks/useConversationSearch";
import type { GitWorktreeArchive } from "@/lib/api/types";
import type { Session } from "@/lib/opencode/model";
import type { SearchScope } from "@/lib/search/omniQuery";
import { resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { currentIntlLocale, t } from "../lib/i18n";
import { dateToLocaleDateString } from "../lib/i18n/intl";
import { select, snapshot } from "../state/bind";
import { ArchivedWorktreeRow } from "./archived-worktree-row";
import { Button } from "./button";
import { cx } from "./class-names";
import { ContextMenu } from "./context-menu";
import { ConversationResultRow } from "./conversation-result-row";
import { DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { MatchHighlight } from "./match-highlight/match-highlight";
import type { MatchSegment } from "./match-highlight/match-highlight.states";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SearchInMenu } from "./search-in-menu";
import { SearchStatusMark } from "./search-status-mark";
import { SessionSearchInput } from "./session-search-input";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type ArchiveBucket = {
  key: string;
  kind: "project" | "space" | "other";
  label: string;
  directory: string;
  projectId?: string;
  sessions: Session[];
};

export type ArchiveWorktreeGroup = { archive: GitWorktreeArchive; sessions: Session[] };

export type ArchiveSearchRequest = { text: string; scope: SearchScope; bucket: ArchiveBucket | null; sessions: readonly Session[] };

export type ArchiveMessageMatches = {
  status: "loading" | "ready" | "error" | "unavailable" | "too-short";
  hits: readonly { id: string; segments: readonly MatchSegment[] }[];
  pageError?: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMore: () => void;
};

export type ArchiveConversationSearch = {
  results: readonly ConversationResult[];
  totalCount: number | null;
  contentStatus: ContentSearchStatus;
  failure: string | null;
  countForBucket: (bucket: ArchiveBucket) => number | null;
  context: (result: ConversationResult, mobile: boolean) => ConversationResultContext;
  excerptSegments?: (result: ConversationResult) => readonly MatchSegment[];
  loadMore: () => void;
  expandedMatches?: (sessionId: string) => ArchiveMessageMatches;
};

export type ArchiveSessionsStatus = "idle" | "loading" | "ready" | "error";

export type ArchiveSessionsViewProps = {
  layout: "page" | "mobile";
  onLeave: () => void;
  sessions?: readonly Session[];
  buckets?: readonly ArchiveBucket[];
  sessionsStatus?: ArchiveSessionsStatus;
  labelOf?: (directory: string) => string;
  isSpaceArchive?: (directory: string) => boolean;
  parentTitles?: ReadonlyMap<string, string>;
  worktreeGroups?: (bucket: ArchiveBucket) => readonly ArchiveWorktreeGroup[];
  worktreeArchiveBusy?: (archiveId: string) => boolean;
  onRestoreWorktree?: (project: { id: string; path: string }, archive: GitWorktreeArchive) => void;
  onDeleteWorktree?: (project: { id: string; path: string }, archive: GitWorktreeArchive) => void;
  worktreeArchiveDialog?: JSX.Element;
  conversationSearch?: (request: ArchiveSearchRequest) => ArchiveConversationSearch;
  openSessionLink?: (sessionId: string, messageId: string | null) => void;
  requestDelete?: (sessions: readonly Session[]) => void;
  testID?: string;
};

const PAGE_SIZE = 100;
const WIDE_SIDEBAR_MIN_WIDTH = 672;
const NO_SESSIONS: readonly Session[] = [];
const NO_BUCKETS: readonly ArchiveBucket[] = [];
const NO_TITLES: ReadonlyMap<string, string> = new Map();
const MICRO = "text-[12px] leading-[17px]";
const UI_LABEL = "text-[13.5px] leading-[20px]";
const IDLE_SEARCH: ArchiveConversationSearch = {
  results: [],
  totalCount: 0,
  contentStatus: { kind: "idle" },
  failure: null,
  countForBucket: () => 0,
  context: () => ({ project: null, folderLabel: null, branchLabel: null, worktreeFolder: null, spaceLabel: null }),
  loadMore: () => undefined,
};

const groupByParent = (sessions: readonly Session[]): Session[] => {
  const byParent = new Map<string, Session[]>();
  for (const session of sessions) {
    if (!session.parentID) continue;
    const siblings = byParent.get(session.parentID);
    if (siblings) siblings.push(session);
    else byParent.set(session.parentID, [session]);
  }
  const grouped: Session[] = [];
  const placedParents = new Set<string>();
  for (const session of sessions) {
    if (!session.parentID) {
      grouped.push(session);
      continue;
    }
    if (placedParents.has(session.parentID)) continue;
    placedParents.add(session.parentID);
    grouped.push(...(byParent.get(session.parentID) ?? []));
  }
  return grouped;
};

const sessionTime = (session: Session) => session.time?.archived ?? session.time?.updated ?? session.time?.created ?? Date.now();

function formatDate(time: number): string {
  const date = new Date(time);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    const elapsed = today.getTime() - time;
    if (elapsed < 60_000) return t("common.relative.justNow");
    if (elapsed < 3_600_000) return t("common.relative.minutesAgoShort", { count: Math.floor(elapsed / 60_000) });
    return t("common.relative.hoursAgoShort", { count: Math.floor(elapsed / 3_600_000) });
  }
  today.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return t("common.date.yesterday");
  return dateToLocaleDateString(date, currentIntlLocale(), { month: "short", day: "numeric", year: "numeric" }).replace(",", "");
}

function ExpandedArchiveMatches(props: { state: ArchiveMessageMatches; excerptId: string | undefined; testID: (id: string) => string | undefined; onOpen: (id: string) => void }) {
  const status = () => {
    const state = props.state;
    if (state.status === "loading") return t("search.omni.status.searching");
    if (state.status === "error" || state.pageError) return t("search.omni.status.error");
    if (state.status === "unavailable") return t("search.omni.status.unsupported");
    if (state.status === "too-short") return t("search.omni.status.tooShort");
    return null;
  };
  return (
    <View accessibilityLiveRegion="polite" class="ms-3 gap-0.5">
      {props.state.hits.filter((hit) => hit.id !== props.excerptId).map((hit) => (
        <View testID={props.testID(hit.id)} role="button" class={cx("w-full text-muted-foreground hover:text-foreground", MICRO)} onPress={() => props.onOpen(hit.id)}>
          <Text class="truncate text-start"><MatchHighlight segments={hit.segments} /></Text>
        </View>
      ))}
      {status() ? <Text class={cx("text-muted-foreground", MICRO)}>{status()}</Text> : null}
      {props.state.status === "ready" && props.state.hasMore ? (
        <View
          role="button"
          disabled={props.state.loadingMore}
          onPress={() => props.state.loadMore()}
          class={cx("text-muted-foreground hover:text-foreground", MICRO)}
        >
          <Text>{t("search.omni.result.loadMore")}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function ArchiveSessionsView(props: ArchiveSessionsViewProps) {
  const selectedKey = signal<string | null>(null);
  const visibleCount = signal(PAGE_SIZE);
  const text = signal("");
  const searchScope = signal<SearchScope>("everything");
  const expanded = signal<ReadonlySet<string>>(new Set());
  const width = signal(0);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const mobile = () => props.layout === "mobile";

  const sessions = () => props.sessions ?? NO_SESSIONS;
  const buckets = () => props.buckets ?? NO_BUCKETS;
  const parentTitles = () => props.parentTitles ?? NO_TITLES;
  const labelOf = (directory: string) =>
    props.labelOf ? props.labelOf(directory) : directory || t("sessions.archivePage.otherProjects");
  const normalizedQuery = () => text().toLowerCase();
  const hasSearchQuery = () => normalizedQuery() !== "";
  const selectedBucket = () => {
    const key = selectedKey();
    return key === null ? null : (buckets().find((bucket) => bucket.key === key) ?? null);
  };
  const searchedSessions = () => selectedBucket()?.sessions ?? sessions();
  const search = computed(() =>
    hasSearchQuery() && props.conversationSearch
      ? props.conversationSearch({ text: normalizedQuery(), scope: searchScope(), bucket: selectedBucket(), sessions: searchedSessions() })
      : IDLE_SEARCH);

  const worktreeGroups = () => {
    const bucket = selectedBucket();
    if (hasSearchQuery() || bucket?.kind !== "project") return [];
    return (props.worktreeGroups?.(bucket) ?? []).map((group) => ({ ...group, sessions: groupByParent(group.sessions) }));
  };
  const inWorktreeGroup = () => new Set(worktreeGroups().flatMap((group) => group.sessions.map((session) => session.id)));
  const filteredSessions = () => {
    const bucket = selectedBucket();
    if (bucket === null) return groupByParent(sessions());
    const grouped = inWorktreeGroup();
    return groupByParent(bucket.sessions.filter((session) => !grouped.has(session.id)));
  };
  const visibleSessions = () => filteredSessions().slice(0, visibleCount());
  const remainingCount = () => (hasSearchQuery() ? search().results.length : filteredSessions().length) - visibleCount();
  const archiveCount = () => sessions().length;
  const countForBucket = (bucket: ArchiveBucket) => (hasSearchQuery() ? search().countForBucket(bucket) : bucket.sessions.length);
  const isRestorable = (session: Session) => {
    const directory = resolveGlobalSessionDirectory(session) ?? "";
    return Boolean(session.time?.archived) && !(props.isSpaceArchive?.(directory) ?? false);
  };
  const untitled = () => t("sessions.sidebar.session.untitled");
  const parentTitleAbove = (rows: readonly Session[], index: number): string | null => {
    const parentID = rows[index]?.parentID;
    if (!parentID || rows[index - 1]?.parentID === parentID) return null;
    return parentTitles().get(parentID) || untitled();
  };

  const selectBucket = (key: string | null) => {
    selectedKey.set(key);
    visibleCount.set(PAGE_SIZE);
  };

  const runSearch = (next: string) => {
    const had = untracked(hasSearchQuery);
    if (next.toLowerCase() !== untracked(normalizedQuery)) expanded.set(new Set());
    text.set(next);
    if (next === "") searchScope.set("everything");
    else if (!had) selectedKey.set(null);
    visibleCount.set(PAGE_SIZE);
  };

  const openSession = (session: Session) => {
    const directory = resolveGlobalSessionDirectory(session);
    snapshot(useSessionUIStore).setCurrentSession(session.id, directory ?? undefined);
    props.onLeave();
  };

  const restoreSession = (session: Session) => {
    void snapshot(useSessionUIStore).unarchiveSession(session.id).then((success) => {
      if (success) toast.success(t("sessions.sidebar.session.restore.success"));
      else toast.error(t("sessions.sidebar.session.restore.error"));
    });
  };

  const copySessionId = (sessionId: string) => {
    void Clipboard.writeText(sessionId)
      .then((result) => {
        if (result !== "failed") toast.success(t("sessions.sidebar.session.copyId.success"));
        else toast.error(t("sessions.sidebar.session.copyId.error"));
      })
      .catch(() => toast.error(t("sessions.sidebar.session.copyId.error")));
  };

  const requestDelete = (rows: readonly Session[]) => props.requestDelete?.(rows);

  const countText = (count: number) =>
    count === 1 ? t("sessions.archivePage.countSingle", { count }) : t("sessions.archivePage.countPlural", { count });
  const countLabel = () => {
    const shown = hasSearchQuery() ? search().totalCount : filteredSessions().length;
    return shown === null ? null : countText(shown);
  };

  const emptyLabel = () => {
    const status = props.sessionsStatus ?? "ready";
    const contentStatus = search().contentStatus;
    if (archiveCount() === 0 && status === "error") return t("sessions.sidebar.group.empty.loadFailed");
    if (archiveCount() === 0 && status !== "ready") return t("sessions.sidebar.group.empty.loadingSessions");
    if (hasSearchQuery() && (contentStatus.kind === "loading" || (contentStatus.kind === "ready" && contentStatus.indexing))) {
      return t("search.omni.status.searching");
    }
    return hasSearchQuery() ? t("sessions.archivePage.empty.noMatches") : t("sessions.archivePage.empty.noArchived");
  };

  const emptyState = () => (
    <View testID={part("empty")} class="items-center py-10">
      <Text class={cx(UI_LABEL, "text-center font-semibold text-muted-foreground")}>{emptyLabel()}</Text>
    </View>
  );

  const searchInput = () => (
    <SessionSearchInput
      testID={part("search")}
      value={text()}
      onSearch={runSearch}
      mobile={mobile()}
      placeholder={t("sessions.archivePage.searchPlaceholder")}
      clearLabel={t("sessions.sidebar.header.search.clear")}
      trailing={
        hasSearchQuery() ? (
          <View class="flex-row items-center">
            <SearchStatusMark status={search().contentStatus} scope={searchScope()} />
            <SearchInMenu
              mobile={mobile()}
              scope={searchScope()}
              onChange={(next: SearchScope) => {
                expanded.set(new Set());
                searchScope.set(next);
                visibleCount.set(PAGE_SIZE);
              }}
            />
          </View>
        ) : undefined
      }
    />
  );

  const restoreLabel = (title: string) => t("sessions.archivePage.restoreSessionAria", { title });

  const searchResultRows = (onMobile: boolean) => {
    const current = search();
    if (current.results.length === 0) return emptyState();
    return current.results.slice(0, visibleCount()).map((result) => {
      const session = searchedSessions().find((candidate) => candidate.id === result.sessionId);
      const restorable = Boolean(session?.time?.archived) && !(props.isSpaceArchive?.(result.directory ?? "") ?? false);
      const showMatches = () => expanded().has(result.sessionId) ? search().expandedMatches?.(result.sessionId) : undefined;
      const openMessage = (messageId: string) => {
        props.openSessionLink?.(result.sessionId, messageId);
        props.onLeave();
      };
      const expand = current.expandedMatches && result.moreMatches > 0
        ? () => expanded.update((previous) => new Set(previous).add(result.sessionId))
        : undefined;
      return (
        <View testID={part(`result-${result.sessionId}`)}>
          <ConversationResultRow
            testID={part(`hit-${result.sessionId}`)}
            result={result}
            context={current.context(result, onMobile)}
            excerptSegments={current.excerptSegments?.(result)}
            mobile={onMobile}
            onOpen={() => {
              props.openSessionLink?.(result.sessionId, null);
              props.onLeave();
            }}
            onOpenExcerpt={() => {
              if (result.excerpt) openMessage(result.excerpt.messageId);
            }}
            onShowMoreMatches={expand}
            trailing={
              restorable ? (
                <Tooltip content={restoreLabel(result.title)}>
                  <Button
                    variant="ghost"
                    size={onMobile ? "lg" : "xs"}
                    class={onMobile ? "min-h-11 min-w-11" : undefined}
                    accessibilityLabel={restoreLabel(result.title)}
                    onPress={() => {
                      if (session) restoreSession(session);
                    }}
                  >
                    <Icon name="inbox-unarchive" class="size-3.5" />
                  </Button>
                </Tooltip>
              ) : null
            }
          />
          {(() => {
            const matches = showMatches();
            return matches ? (
              <ExpandedArchiveMatches state={matches} excerptId={result.excerpt?.messageId} testID={(id) => part(`match-${id}`)} onOpen={openMessage} />
            ) : null;
          })()}
        </View>
      );
    });
  };

  const hasMoreContent = () => {
    const status = search().contentStatus;
    return status.kind === "ready" && status.hasMore;
  };
  const showMoreButton = () =>
    remainingCount() > 0 || (hasSearchQuery() && hasMoreContent()) ? (
      <View
        testID={part("show-more")}
        role="button"
        accessibilityLabel={t("sessions.sidebar.group.showMore")}
        onPress={() => {
          visibleCount.set(untracked(visibleCount) + PAGE_SIZE);
          if (untracked(hasMoreContent)) untracked(search).loadMore();
        }}
        class={cx(
          "flex-row items-center justify-start rounded-md text-muted-foreground hover:text-foreground",
          mobile() ? cx("min-h-10 px-3", MICRO) : "mt-1 px-2 py-1 text-[12px] leading-[15px]",
        )}
      >
        <Text>{t("sessions.sidebar.group.showMore")}</Text>
      </View>
    ) : null;

  const worktreeTiles = (render: (session: Session, index: number, rows: readonly Session[], indent: boolean) => JSX.Element) => {
    const bucket = selectedBucket();
    const project = bucket?.projectId ? { id: bucket.projectId, path: bucket.directory } : null;
    const groups = worktreeGroups();
    if (groups.length === 0) return null;
    return (
      <View class={cx("gap-2", mobile() && "px-3", visibleSessions().length > 0 && "pb-3")}>
        {groups.map(({ archive, sessions: groupSessions }) => (
          <View testID={part(`worktree-${archive.id}`)} class="rounded-lg bg-oc-tile p-1">
            <ArchivedWorktreeRow
              archive={archive}
              busy={props.worktreeArchiveBusy?.(archive.id) ?? false}
              touch={mobile() ? true : undefined}
              onRestore={() => {
                if (project) props.onRestoreWorktree?.(project, archive);
              }}
              onDelete={() => {
                if (project) props.onDeleteWorktree?.(project, archive);
              }}
            />
            {groupSessions.map((session, index) => render(session, index, groupSessions, true))}
          </View>
        ))}
      </View>
    );
  };

  const parentLine = (title: string, indentClass: string) => (
    <Text class={cx("truncate pt-2 pe-2 text-muted-foreground", MICRO, indentClass)}>{title}</Text>
  );

  const renderMobileSessionRow = (session: Session, index: number, rows: readonly Session[], inTile: boolean) => {
    const directory = resolveGlobalSessionDirectory(session) ?? "";
    const title = session.title || untitled();
    const parentTitle = parentTitleAbove(rows, index);
    const indent = inTile ? (session.parentID ? "ps-[2.875rem]" : "ps-[2.125rem]") : session.parentID ? "ps-7" : "ps-4";
    return (
      <View>
        {parentTitle ? parentLine(parentTitle, inTile ? "ps-[2.125rem]" : "ps-4") : null}
        <View testID={part(`row-${session.id}`)} class="flex-row items-center pe-1.5">
          <View
            testID={part(`open-${session.id}`)}
            role="button"
            accessibilityLabel={title}
            onPress={() => openSession(session)}
            class={cx("min-h-10 min-w-0 flex-1 flex-row items-center py-1 pe-2", indent)}
          >
            <View class="min-w-0 flex-1">
              <Text class={cx("truncate text-foreground", UI_LABEL)}>{title}</Text>
              <View class={cx("flex-row items-center gap-2.5 text-muted-foreground", MICRO)}>
                {selectedBucket() === null ? <Text class="min-w-0 flex-1 truncate">{labelOf(directory)}</Text> : null}
                <Text class="shrink-0 tabular-nums">{formatDate(sessionTime(session))}</Text>
              </View>
            </View>
          </View>
          {isRestorable(session) ? (
            <Button
              testID={part(`restore-${session.id}`)}
              variant="ghost"
              size="lg"
              class="w-10 shrink-0 px-0 text-muted-foreground"
              accessibilityLabel={restoreLabel(title)}
              onPress={() => restoreSession(session)}
            >
              <Icon name="inbox-unarchive" class="size-5" />
            </Button>
          ) : null}
        </View>
      </View>
    );
  };

  const renderChip = (key: string, label: string, count: number | null, selected: boolean, onSelect: () => void, fromDeletedSpace = false) => (
    <Button testID={part(`bucket-${key}`)} variant="chip" size="sm" class="shrink-0" pressed={selected} accessibilityLabel={label} onPress={onSelect}>
      {fromDeletedSpace ? <Icon name="instance" class="size-3.5" /> : null}
      <Text class="max-w-40 truncate">{label}</Text>
      {count === null ? null : <Text class="tabular-nums text-muted-foreground">{String(count)}</Text>}
    </Button>
  );

  const renderDirectoryItem = (
    key: string,
    label: string,
    count: number | null,
    isSelected: boolean,
    onSelect: () => void,
    sessionsForDelete?: readonly Session[],
    fromDeletedSpace = false,
  ) => (
    <View class="group relative">
      <View
        testID={part(`bucket-${key}`)}
        role="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: isSelected }}
        accessibilityHint={fromDeletedSpace ? t("spaces.archive.groupTitle", { name: label }) : undefined}
        onPress={onSelect}
        class={cx(
          "w-full min-w-0 flex-row items-center gap-2 rounded-md px-2 py-1.5",
          UI_LABEL,
          sessionsForDelete ? "group-hover:pe-8 group-focus-within:pe-8" : "",
          isSelected ? "bg-interactive-selection text-foreground" : "text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground",
        )}
      >
        {fromDeletedSpace ? <Icon name="instance" class="h-3.5 w-3.5 shrink-0" /> : null}
        <Text class="min-w-0 flex-1 truncate">{label}</Text>
        {count === null ? null : <Text class={cx("shrink-0 text-muted-foreground", MICRO)}>{String(count)}</Text>}
      </View>
      {sessionsForDelete ? (
        <View class="absolute end-1 top-0 bottom-0 justify-center">
          <Tooltip side="bottom" sideOffset={4} content={t("sessions.archivePage.deleteProject")}>
            <TooltipPressable
              testID={part(`delete-bucket-${key}`)}
              role="button"
              accessibilityLabel={t("sessions.archivePage.deleteProjectAria", { label })}
              onPress={() => requestDelete(sessionsForDelete)}
              class="h-6 w-6 items-center justify-center rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-destructive"
            >
              <Icon name="delete-bin" class="h-3.5 w-3.5" />
            </TooltipPressable>
          </Tooltip>
        </View>
      ) : null}
    </View>
  );

  const renderSessionRow = (session: Session, index: number, rows: readonly Session[], indent = false) => {
    const title = session.title || untitled();
    const restorable = isRestorable(session);
    const parentTitle = parentTitleAbove(rows, index);
    return (
      <View>
        {parentTitle ? parentLine(parentTitle, indent ? "ps-[1.875rem]" : "ps-2") : null}
        <ContextMenu
          popupClass="min-w-[180px]"
          trigger={
            <View
              testID={part(`row-${session.id}`)}
              role="button"
              accessibilityLabel={title}
              onPress={() => openSession(session)}
              class={cx(
                "group relative flex-row items-center gap-3 rounded-md py-1 pe-2 hover:bg-interactive-hover/40 hover:pe-14 focus-within:pe-14",
                indent ? (session.parentID ? "ps-[2.875rem]" : "ps-[1.875rem]") : session.parentID ? "ps-6" : "ps-2",
              )}
            >
              <Text class={cx("min-w-0 flex-1 truncate text-foreground", UI_LABEL)}>{title}</Text>
              <Text class="shrink-0 text-[11.52px] leading-[17px] text-muted-foreground">{formatDate(sessionTime(session))}</Text>
              {restorable ? (
                <View
                  testID={part(`restore-${session.id}`)}
                  role="button"
                  accessibilityLabel={restoreLabel(title)}
                  onPress={() => restoreSession(session)}
                  class="absolute end-7 top-0 bottom-0 my-auto h-6 w-6 items-center justify-center rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-foreground"
                >
                  <Icon name="inbox-unarchive" class="h-3.5 w-3.5" />
                </View>
              ) : null}
              <View
                testID={part(`delete-${session.id}`)}
                role="button"
                accessibilityLabel={t("sessions.archivePage.deleteSessionAria", { title })}
                onPress={() => requestDelete([session])}
                class="absolute end-1 top-0 bottom-0 my-auto h-6 w-6 items-center justify-center rounded-md text-muted-foreground opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-destructive"
              >
                <Icon name="delete-bin" class="h-3.5 w-3.5" />
              </View>
            </View>
          }
        >
          <DropdownMenuItem icon="file-copy" label={t("sessions.sidebar.session.menu.copyId")} onSelect={() => copySessionId(session.id)} />
          {restorable ? (
            <DropdownMenuItem icon="inbox-unarchive" label={t("sessions.sidebar.bulkActions.restore")} onSelect={() => restoreSession(session)} />
          ) : null}
          <DropdownMenuItem
            icon="delete-bin"
            variant="destructive"
            label={t("sessions.sidebar.bulkActions.delete")}
            onSelect={() => requestDelete([session])}
          />
        </ContextMenu>
      </View>
    );
  };

  const results = (render: (session: Session, index: number, rows: readonly Session[], indent: boolean) => JSX.Element) =>
    hasSearchQuery()
      ? searchResultRows(mobile())
      : visibleSessions().length === 0 && worktreeGroups().length === 0
        ? emptyState()
        : visibleSessions().map((session, index) => render(session, index, visibleSessions(), false));

  return () =>
    mobile() ? (
      <View testID={props.testID} class="h-full min-h-0 flex-1">
        <View testID={part("toolbar")} class="shrink-0 gap-2 pt-3">
          <View class="px-3">
            {searchInput()}
            {hasSearchQuery() && search().failure ? (
              <Text testID={part("failure")} accessibilityLiveRegion="polite" class={cx("px-2.5 pt-1 text-muted-foreground", MICRO)}>
                {search().failure ?? ""}
              </Text>
            ) : null}
          </View>
          {buckets().length > 0 ? (
            <View class="flex-row gap-1.5 overflow-hidden px-3 pb-0.5">
              {renderChip("__all__", t("sessions.archivePage.all"), hasSearchQuery() ? search().totalCount : archiveCount(), selectedKey() === null, () =>
                selectBucket(null),
              )}
              {buckets().map((bucket) =>
                renderChip(bucket.key, bucket.label, countForBucket(bucket), selectedKey() === bucket.key, () => selectBucket(bucket.key), bucket.kind === "space"),
              )}
            </View>
          ) : null}
          {countLabel() && (archiveCount() > 0 || (props.sessionsStatus ?? "ready") === "ready") ? (
            <Text testID={part("count")} accessibilityLiveRegion="polite" class={cx("px-4 text-muted-foreground", MICRO)}>
              {countLabel() ?? ""}
            </Text>
          ) : null}
        </View>
        <ScrollableOverlay outerClass="min-h-0 flex-1" contentClass="pt-1 pb-2" disableHorizontal>
          {worktreeTiles(renderMobileSessionRow)}
          <View testID={part("results")}>
            {results(renderMobileSessionRow)}
            {showMoreButton()}
          </View>
        </ScrollableOverlay>
        {props.worktreeArchiveDialog}
      </View>
    ) : (
      <View
        testID={props.testID}
        onLayout={(event) => width.set(event.bounds.size.width)}
        class="absolute inset-0 z-10 bg-background"
      >
        <View class="min-h-0 flex-1 flex-row">
          {width() >= WIDE_SIDEBAR_MIN_WIDTH ? (
            <View testID={part("buckets")} class="w-64 shrink-0 border-e border-edge">
              <ScrollableOverlay outerClass="flex-1 min-h-0" contentClass="gap-0.5 p-2" disableHorizontal>
                {renderDirectoryItem("__all__", t("sessions.archivePage.all"), hasSearchQuery() ? search().totalCount : archiveCount(), selectedKey() === null, () =>
                  selectBucket(null),
                )}
                {buckets().map((bucket) =>
                  renderDirectoryItem(
                    bucket.key,
                    bucket.label,
                    countForBucket(bucket),
                    selectedKey() === bucket.key,
                    () => selectBucket(bucket.key),
                    bucket.sessions.length > 0 ? bucket.sessions : undefined,
                    bucket.kind === "space",
                  ),
                )}
              </ScrollableOverlay>
            </View>
          ) : null}
          <View class="min-w-0 flex-1">
            <View testID={part("toolbar")} class="px-6 pt-3">
              <View class="w-full max-w-3xl flex-row items-center gap-3 self-center">
                <View class="min-w-0 flex-1">{searchInput()}</View>
                {countLabel() && width() >= WIDE_SIDEBAR_MIN_WIDTH ? (
                  <View class="h-8 shrink-0 flex-row items-center">
                    <Text testID={part("count")} accessibilityLiveRegion="polite" class={cx("text-muted-foreground", MICRO)}>
                      {countLabel() ?? ""}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>
            <ScrollableOverlay outerClass="min-h-0 flex-1" contentClass="px-6 py-3" disableHorizontal>
              <View testID={part("results")} class="w-full max-w-3xl gap-0.5 self-center">
                {worktreeTiles(renderSessionRow)}
                {results(renderSessionRow)}
                {showMoreButton()}
              </View>
            </ScrollableOverlay>
          </View>
        </View>
        {props.worktreeArchiveDialog}
      </View>
    );
}

export type ArchiveViewProps = Omit<ArchiveSessionsViewProps, "layout" | "onLeave">;

export function ArchiveView(props: ArchiveViewProps) {
  const open = select(useUIStore, (state) => state.isArchivePageOpen);
  const openCount = select(useUIStore, (state) => state.archivePageOpenCount);
  const leave = () => snapshot(useUIStore).setArchivePageOpen(false);
  return (
    <Each of={open() ? [openCount()] : []} key={(generation) => generation}>
      {() => <ArchiveSessionsView {...props} layout="page" onLeave={leave} />}
    </Each>
  );
}
