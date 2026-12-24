import { requestReasoningReveal } from "@/components/chat/search/reasoningReveal";
import { formatSessionCompactDateLabel } from "@/components/session/sidebar/utils";
import { useMessageSearch } from "@/hooks/useMessageSearch";
import { leadWithMatch, splitSnippet, type MessageSearchHit } from "@/lib/messageSearch";
import { openSessionLink } from "@/lib/router/openSessionFromRoute";

import { useHook } from "../../state/hooks/use-hook";
import type { SessionProjectScrollerModel } from "../../ui/session-project-scroller";
import type { SidebarMessageHit, SidebarMessageMatches, SidebarMessageMatchesRequest, SidebarMessageMatchesState } from "../../ui/sidebar-conversation-row";

type SearchRow = NonNullable<SessionProjectScrollerModel["searchRow"]>;
type MessageSearchState = ReturnType<typeof useMessageSearch>["state"];

// React's SidebarMessageMatches: each hit's snippet, led to its first match.
const hitOf = (hit: MessageSearchHit): SidebarMessageHit => ({ id: hit.id, role: hit.role, segments: leadWithMatch(splitSnippet(hit.snippet)) });

const matchesState = (state: MessageSearchState): SidebarMessageMatchesState => {
  switch (state.status) {
    case "idle":
    case "too-short":
    case "unavailable":
      return { status: state.status };
    case "loading":
    case "error":
      return { status: state.status, hits: state.hits.map(hitOf) };
    case "ready":
      return { status: "ready", hits: state.hits.map(hitOf), next: state.next, loadingMore: state.loadingMore, pageError: state.pageError };
  }
};

// React's SidebarMessageMatches runs useMessageSearch for as long as the list is shown; the row
// unit asks once per shown list, so the hook lives with that list.
const messageMatches = (request: SidebarMessageMatchesRequest): SidebarMessageMatches => {
  const search = useHook(() => useMessageSearch({ ...request, enabled: true }));
  return {
    get state() { return matchesState(search().state); },
    loadMore: () => search().loadMore(),
  };
};

// React's SidebarConversationRow.open.
const openSession = (sessionId: string, messageId: string | null): void => {
  requestReasoningReveal(null);
  void openSessionLink(sessionId, messageId);
};

/** What React's SidebarConversationRow does itself, given to the NSH row unit. */
export const sidebarSearchRow: SearchRow = (result, mobile) => ({
  openSession,
  messageMatches,
  formatAge: formatSessionCompactDateLabel,
  // React's ConversationResultRow: the snippet led to its first match within 48 characters on phones, 20 elsewhere.
  excerptSegments: result.excerpt ? leadWithMatch(splitSnippet(result.excerpt.snippet), mobile ? 48 : 20) : undefined,
});
