import type { ReceivedPageItem } from "@/lib/received-pages/api";
import type { WaitingPage } from "@/lib/share-pages/api";

export const RECEIVED_UNIT = "received-pages-tab";
const DATE = Date.UTC(2024, 6, 3, 12);
export const first: ReceivedPageItem = {
  receivedId: "release", shareId: "share_fixture_release", title: "Release choices", host: "example.test", status: "open", kind: "ui",
  wantsAnswer: true, expiresAt: null, attemptsLeft: null, opened: false, via: "link", sender: null, createdAt: DATE, answer: null,
};
const second: ReceivedPageItem = {
  ...first, receivedId: "rollout", shareId: "share_fixture_rollout", title: null, status: "locked", via: "account", sender: { label: "Release team", contact: "keys-changed" }, createdAt: DATE - 1,
};
const sent: WaitingPage = {
  sessionId: "ses_pending_feedback", callId: "call_feedback", title: "Questions for the release team", documentReady: true,
  recipients: [{ recipientId: "team", label: "Release team", status: "open", delivery: "account", email: null, link: null, pin: null, sentAt: DATE, expiresAt: null, opens: [], error: null }],
};

export type ReceivedState = {
  id: string;
  pages: ReceivedPageItem[] | null;
  waiting?: WaitingPage[];
  error?: string;
  turnedOff?: boolean;
  width?: number;
  locale?: "ar" | "uk";
  revisit?: boolean;
};

export const receivedPagesTabStates: readonly ReceivedState[] = [
  { id: RECEIVED_UNIT, pages: [first, second] },
  { id: `${RECEIVED_UNIT}-empty`, pages: [] },
  { id: `${RECEIVED_UNIT}-loading`, pages: null },
  { id: `${RECEIVED_UNIT}-error`, pages: null, error: "Fixture could not load pages" },
  { id: `${RECEIVED_UNIT}-turned-off`, pages: [], turnedOff: true },
  { id: `${RECEIVED_UNIT}-waiting`, pages: [first], waiting: [sent] },
  { id: `${RECEIVED_UNIT}-waiting-only`, pages: [], waiting: [sent] },
  { id: `${RECEIVED_UNIT}-waiting-loading`, pages: null, waiting: [sent] },
  { id: `${RECEIVED_UNIT}-narrow`, pages: [first, second], width: 240 },
  { id: `${RECEIVED_UNIT}-rtl`, pages: [first, second], locale: "ar" },
  { id: `${RECEIVED_UNIT}-uk`, pages: [], locale: "uk" },
  { id: `${RECEIVED_UNIT}-revisit`, pages: Array.from({ length: 24 }, (_, index) => ({ ...first, receivedId: `page-${index}`, title: `Shared page ${index + 1}`, createdAt: DATE - index })), revisit: true },
];

export function receivedState(id: string | null | undefined): ReceivedState {
  return receivedPagesTabStates.find((state) => state.id === id) ?? receivedPagesTabStates[0];
}
