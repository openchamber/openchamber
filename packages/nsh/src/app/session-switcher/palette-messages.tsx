import { effect, signal } from "nsh";
import type { Accessor } from "nsh";

import { requestReasoningReveal } from "@/components/chat/search/reasoningReveal";
import { useMessageSearch } from "@/hooks/useMessageSearch";
import { readMessageSearchStatus, splitSnippet, type MessageSearchHit, type MessageSearchServerStatus } from "@/lib/messageSearch";
import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { memo, select, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { PaletteEntry, PaletteMessages, ViewMode } from "../../ui/command-palette/command-palette";
import { messageHitCommandItem } from "../../ui/command-palette-messages";
import { projectLabelFor } from "./palette";
import { isSessionDirectoryListed } from "./switcher-items";

const MESSAGE_PREVIEW_LIMIT = 3;
const MESSAGE_PAGE_SIZE = 30;
const DEBOUNCE_MS = 200;

type SearchState = ReturnType<typeof useMessageSearch>["state"];

const hitsOf = (state: SearchState): MessageSearchHit[] => ("hits" in state ? state.hits : []);
const pageFailed = (state: SearchState) => state.status === "error" || (state.status === "ready" && state.pageError === true);

export type PaletteMessageSearch = {
  groups: Accessor<{ messages: PaletteEntry[]; archivedMessages: PaletteEntry[] }>;
  info: Accessor<PaletteMessages>;
};

export function paletteMessageSearch(input: {
  open: Accessor<boolean>;
  query: Accessor<string>;
  mode: Accessor<ViewMode>;
  onOpenMessage: (hit: MessageSearchHit) => void;
}): PaletteMessageSearch {
  const debounced = signal("");
  effect(() => {
    const query = input.query();
    const timer = setTimeout(() => debounced.set(query), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  });
  const searchEnabled = select(useUIStore, (state) => state.messageSearchEnabled);
  const enabled = () => input.open() && searchEnabled();
  const limit = () => (input.mode() === "messages" ? MESSAGE_PAGE_SIZE : MESSAGE_PREVIEW_LIMIT);
  const active = useHook(() => useMessageSearch({ query: debounced(), enabled: enabled(), limit: limit(), lifecycle: "all" }));
  const archived = useHook(() => useMessageSearch({ query: debounced(), enabled: enabled(), limit: limit(), lifecycle: "archived" }));

  const unavailable = signal<MessageSearchServerStatus["state"] | null>(null);
  effect(() => {
    debounced();
    if (!enabled() || active().state.status !== "unavailable") {
      unavailable.set(null);
      return;
    }
    const controller = new AbortController();
    unavailable.set(null);
    void readMessageSearchStatus(controller.signal)
      .then((status) => { if (!controller.signal.aborted) unavailable.set(status.state); })
      .catch(() => { if (!controller.signal.aborted) unavailable.set("unsupported"); });
    return () => controller.abort();
  });

  const hits = memo(() => {
    const projects = track(useProjectsStore).projects;
    const worktrees = track(useSessionUIStore).availableWorktreesByProject;
    const globals = track(useGlobalSessionsStore);
    const activeIds = new Set(globals.activeSessions.map((session) => session.id));
    const archivedIds = new Set(globals.archivedSessions.map((session) => session.id));
    const listed = (hit: MessageSearchHit) => isSessionDirectoryListed(hit.directory, projects, worktrees);
    const messages = hitsOf(active().state).flatMap((hit) => {
      if (!listed(hit)) return [];
      if (archivedIds.has(hit.sessionId)) return [{ ...hit, archived: true }];
      if (activeIds.has(hit.sessionId)) return [{ ...hit, archived: false }];
      return [hit];
    });
    const answer = hitsOf(archived().state);
    const usable = answer.every((hit) => hit.archived === true);
    const keys = new Set(messages.map((hit) => `${hit.role}:${hit.id}`));
    const archivedMessages = usable ? answer.filter((hit) => !keys.has(`${hit.role}:${hit.id}`) && !activeIds.has(hit.sessionId) && listed(hit)) : [];
    const archivedState = archived().state;
    const moreArchived = usable && archivedState.status === "ready" && archivedState.next !== null;
    const entry = (hit: MessageSearchHit): PaletteEntry => {
      const row = messageHitCommandItem({
        hit,
        projectLabel: projectLabelFor(projects, worktrees, hit.directory),
        snippetSegments: splitSnippet(hit.snippet),
        onSelect: input.onOpenMessage,
      });
      return { id: row.item.id, label: row.item.label, score: 0, render: row.render, select: row.select };
    };
    return { messages, archivedMessages, moreArchived, entries: { messages: messages.map(entry), archivedMessages: archivedMessages.map(entry) } };
  });

  const info = memo((): PaletteMessages => {
    const state = active().state;
    const archivedState = archived().state;
    const { messages, archivedMessages, moreArchived } = hits();
    const off = !searchEnabled() || (state.status === "unavailable" && unavailable() === "off");
    const status = off ? null
      : state.status === "idle" || state.status === "too-short" ? t("search.omni.status.tooShort")
      : state.status === "loading" && messages.length === 0 ? t("search.omni.status.searching")
      : pageFailed(state) || pageFailed(archivedState) ? t("search.omni.status.error")
      : state.status === "unavailable" ? (unavailable() === "failed" ? t("search.omni.status.failed") : t("search.omni.status.unsupported"))
      : null;
    const indexing = state.status === "ready" && state.index?.backfill.state === "running"
      ? t("commandPalette.messages.indexing", { done: state.index.backfill.done, total: state.index.backfill.total })
      : null;
    const noHits = state.status === "ready" && messages.length === 0 && archivedMessages.length === 0;
    const line = (head: string | null) => [head, indexing].filter(Boolean).join(" ") || null;
    return {
      more: state.status === "ready" && state.next ? () => active().loadMore() : undefined,
      moreArchived: moreArchived ? () => archived().loadMore() : undefined,
      loadingMore: state.status === "ready" && state.loadingMore,
      loadingArchived: archivedState.status === "ready" && archivedState.loadingMore,
      canShowAll: messages.length > 0 || archivedMessages.length > 0 || moreArchived || (state.status === "ready" && state.next !== null),
      status: line(status),
      viewStatus: line(status ?? (noHits ? t("search.omni.empty") : null)),
    };
  });

  return { groups: () => hits().entries, info };
}

export function openMessageHit(hit: MessageSearchHit): void {
  requestReasoningReveal(null);
  void openSessionLink(hit.sessionId, hit.id);
}
