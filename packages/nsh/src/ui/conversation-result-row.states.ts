import type { ConversationResult } from "@/hooks/useConversationSearch";

import type { MatchSegment } from "./match-highlight/match-highlight.states";

export type ConversationResultRowMetaItem = {
  key: string;
  text: string;
  dir: "auto" | "ltr";
  priority?: "keep" | "yield";
};

export type ConversationResultRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  result: ConversationResult;
  excerptSegments?: readonly MatchSegment[];
  contextItems?: readonly ConversationResultRowMetaItem[];
  showMoreMatches: boolean;
  props: {
    age?: string;
    selected?: boolean;
    mobile?: boolean;
  };
};

const M0 = "";
const M1 = "";

const result = (overrides: Partial<ConversationResult>): ConversationResult => ({
  sessionId: "ses_fixture",
  title: "Fix the sidebar scroll jump",
  titleRanges: [[8, 15]],
  directory: null,
  archived: false,
  updatedAt: null,
  metadata: null,
  excerpt: { messageId: "msg_fixture", role: "assistant", snippet: `The ${M0}sidebar${M1} scroller now keeps its offset`, createdAt: 0 },
  moreMatches: 3,
  ...overrides,
});

const baseSegments: readonly MatchSegment[] = [
  { text: "The ", matched: false },
  { text: "sidebar", matched: true },
  { text: " scroller now keeps its offset", matched: false },
];

const userSnippet = `Why does the ${M0}sidebar${M1} jump?`;
const userSegments: readonly MatchSegment[] = [
  { text: "Why does the ", matched: false },
  { text: "sidebar", matched: true },
  { text: " jump?", matched: false },
];

const longSnippet = `We looked at every place where the list resets its position before ${M0}sidebar${M1} rows render and found two more that run on every reconnect`;
const longSegments: readonly MatchSegment[] = [
  { text: "…position before ", matched: false },
  { text: "sidebar", matched: true },
  { text: " rows render and found two more that run on every reconnect", matched: false },
];

const rtlTitle = "إصلاح قفزة التمرير في الشريط الجانبي";
const rtlSnippet = `يحافظ ${M0}الشريط${M1} الآن على موضعه`;
const rtlSegments: readonly MatchSegment[] = [
  { text: "يحافظ ", matched: false },
  { text: "الشريط", matched: true },
  { text: " الآن على موضعه", matched: false },
];

const contextItems: readonly ConversationResultRowMetaItem[] = [
  { key: "project", text: "openchamber", dir: "auto", priority: "keep" },
  { key: "branch", text: "bohdan/dev", dir: "ltr" },
  { key: "machine", text: "build-box", dir: "auto", priority: "yield" },
];

export const conversationResultRowStates: readonly ConversationResultRowState[] = [
  { id: "conversation-result-row-base", width: 320, direction: "ltr", result: result({}), excerptSegments: baseSegments, showMoreMatches: true, props: { age: "2h" } },
  { id: "conversation-result-row-selected", width: 320, direction: "ltr", result: result({}), excerptSegments: baseSegments, showMoreMatches: true, props: { age: "2h", selected: true } },
  {
    id: "conversation-result-row-user", width: 320, direction: "ltr",
    result: result({ excerpt: { messageId: "msg_user", role: "user", snippet: userSnippet, createdAt: 0 }, moreMatches: 0 }),
    excerptSegments: userSegments, showMoreMatches: true, props: { age: "5d" },
  },
  { id: "conversation-result-row-no-more-handler", width: 320, direction: "ltr", result: result({}), excerptSegments: baseSegments, showMoreMatches: false, props: { age: "2h" } },
  { id: "conversation-result-row-title-only", width: 320, direction: "ltr", result: result({ excerpt: null, moreMatches: 0 }), showMoreMatches: true, props: {} },
  {
    id: "conversation-result-row-context", width: 320, direction: "ltr", result: result({ excerpt: null, moreMatches: 0 }),
    contextItems, showMoreMatches: true, props: { age: "1w" },
  },
  {
    id: "conversation-result-row-long", width: 320, direction: "ltr",
    result: result({
      title: "Fix the sidebar scroll jump that happens after every reconnect while a long project list is open",
      excerpt: { messageId: "msg_long", role: "assistant", snippet: longSnippet, createdAt: 0 },
      moreMatches: 128,
    }),
    excerptSegments: longSegments, contextItems, showMoreMatches: true, props: { age: "3mo" },
  },
  { id: "conversation-result-row-mobile", width: 320, direction: "ltr", result: result({}), excerptSegments: baseSegments, contextItems, showMoreMatches: true, props: { age: "2h", mobile: true } },
  { id: "conversation-result-row-mobile-title-only", width: 320, direction: "ltr", result: result({ excerpt: null, moreMatches: 0 }), showMoreMatches: true, props: { mobile: true } },
  { id: "conversation-result-row-narrow", width: 160, direction: "ltr", result: result({}), excerptSegments: baseSegments, contextItems, showMoreMatches: true, props: { age: "2h" } },
  {
    id: "conversation-result-row-rtl", width: 320, direction: "rtl",
    result: result({ title: rtlTitle, titleRanges: [[22, 28]], excerpt: { messageId: "msg_rtl", role: "assistant", snippet: rtlSnippet, createdAt: 0 } }),
    excerptSegments: rtlSegments, showMoreMatches: true, props: { age: "2h" },
  },
];
