import type { ConversationResultContext } from "@/components/search/conversationResultContext";
import type { ConversationResult } from "@/hooks/useConversationSearch";
import type { MatchSegment } from "@/lib/search/matchSegments";

export type SidebarConversationRowState =
  | { kind: "row"; id: string; width: number; direction: "ltr" | "rtl"; result: ConversationResult; context: ConversationResultContext; mobile?: boolean; query?: string; searchResponse?: "pending" | "unavailable" | "error" | "too-short"; excerptSegments?: readonly MatchSegment[] }
  | { kind: "more"; id: string; width: number; direction: "ltr" | "rtl"; mobile?: boolean }
  | { kind: "archived"; id: string; width: number; direction: "ltr" | "rtl" }
  | { kind: "show-more"; id: string; width: number; direction: "ltr" | "rtl"; hidden: number; mobile?: boolean };

export const SIDEBAR_CURRENT_SESSION = "ses_current";

const noContext: ConversationResultContext = { project: null, folderLabel: null, branchLabel: null, worktreeFolder: null, spaceLabel: null };
export const sidebarMatchWord = "composer";
export const sidebarFirstHit = { id: "msg_2", role: "user", snippet: "the \uE000composer\uE001 again" } as const;
export const sidebarSecondHit = { id: "msg_3", role: "user", snippet: "an older \uE000composer\uE001 match" } as const;
export const sidebarOtherRoleHit = { id: "msg_agent", role: "assistant", snippet: "\uE000composer\uE001 agent match" } as const;
export const sidebarMatchCursor = "2:msg_3";
export const sidebarMatchResult = { messageId: "msg_1", role: "user", snippet: "the \uE000composer\uE001 loses focus after a paste", createdAt: 0 } as const;
const segments = [{ text: "the ", matched: false }, { text: "composer", matched: true }, { text: " loses focus after a paste", matched: false }];

const result = (patch: Partial<ConversationResult> & { sessionId: string; title: string }): ConversationResult => ({
  titleRanges: [],
  directory: "/Users/dev/app",
  archived: false,
  updatedAt: null,
  metadata: null,
  excerpt: null,
  moreMatches: 0,
  ...patch,
});

export const sidebarConversationRowStates: readonly SidebarConversationRowState[] = [
  { kind: "row", id: "sidebar-conversation-row-chat", width: 300, direction: "ltr", result: result({ sessionId: "ses_chat", title: "Plan the release notes" }), context: noContext },
  { kind: "row", id: "sidebar-conversation-row-folder", width: 300, direction: "ltr", result: result({ sessionId: "ses_folder", title: "Refactor the composer" }), context: { ...noContext, folderLabel: "openchamber" } },
  { kind: "row", id: "sidebar-conversation-row-selected", width: 300, direction: "ltr", result: result({ sessionId: SIDEBAR_CURRENT_SESSION, title: "The session that is open right now" }), context: { ...noContext, folderLabel: "openchamber" } },
  {
    kind: "row", id: "sidebar-conversation-row-match", width: 300, direction: "ltr", query: sidebarMatchWord,
    result: result({ sessionId: "ses_match", title: "Fix the composer focus", titleRanges: [[8, 16]], excerpt: sidebarMatchResult, moreMatches: 3, archived: true, updatedAt: Date.now() - 5 * 60_000 }),
    context: { ...noContext, project: { id: "fixture-project", label: "Project A" } },
    excerptSegments: segments,
  },
  {
    kind: "row", id: "sidebar-conversation-row-match-mobile", width: 360, direction: "ltr", query: sidebarMatchWord, mobile: true,
    result: result({ sessionId: "ses_match_mobile", title: "Fix the composer focus on a phone", titleRanges: [[8, 16]], excerpt: sidebarMatchResult, moreMatches: 3, archived: true, updatedAt: Date.now() - 5 * 60_000 }),
    context: { ...noContext, project: { id: "fixture-mobile-project", label: "Mobile Project" } },
    excerptSegments: segments,
  },
  {
    kind: "row", id: "sidebar-conversation-row-long", width: 220, direction: "ltr",
    result: result({ sessionId: "ses_long", title: "A session with a very long title that cannot fit in the narrow sidebar column" }),
    context: { ...noContext, folderLabel: "a-folder-with-a-long-name" },
  },
  { kind: "row", id: "sidebar-conversation-row-mobile", width: 360, direction: "ltr", mobile: true, result: result({ sessionId: "ses_mobile", title: "Phone layout" }), context: noContext },
  { kind: "row", id: "sidebar-conversation-row-rtl", width: 300, direction: "rtl", result: result({ sessionId: "ses_rtl", title: "Plan the release notes" }), context: { ...noContext, folderLabel: "openchamber" } },
  { kind: "more", id: "sidebar-conversation-row-load-more", width: 300, direction: "ltr" },
  { kind: "more", id: "sidebar-conversation-row-load-more-mobile", width: 300, direction: "ltr", mobile: true },
  { kind: "archived", id: "sidebar-conversation-row-archived", width: 300, direction: "ltr" },
  { kind: "show-more", id: "sidebar-conversation-row-show-archived", width: 300, direction: "ltr", hidden: 12 },
  { kind: "show-more", id: "sidebar-conversation-row-show-archived-mobile", width: 300, direction: "ltr", hidden: 1, mobile: true },
  ...(["pending", "unavailable", "error", "too-short"] as const).map((searchResponse): SidebarConversationRowState => ({
    kind: "row", id: `sidebar-conversation-row-${searchResponse}`, width: 300, direction: "ltr",
    query: searchResponse === "too-short" ? "co" : sidebarMatchWord,
    result: result({ sessionId: `ses_${searchResponse}`, title: `${searchResponse} message search`, excerpt: sidebarMatchResult, moreMatches: 3 }),
    context: noContext,
    searchResponse,
    excerptSegments: segments,
  })),
];
