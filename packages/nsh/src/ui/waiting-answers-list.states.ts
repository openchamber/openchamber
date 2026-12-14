import type { WaitingPage } from "@/lib/share-pages/api";

export const WAITING_SESSION_ID = "ses_waiting";
export const WAITING_SESSION_TITLE = "Pick the lunch place for Friday";

const SENT = Date.parse("2026-03-02T09:30:00Z");

export const WAITING_PAGES: WaitingPage[] = [
  {
    sessionId: WAITING_SESSION_ID,
    callId: "call-1",
    title: "Lunch plan",
    documentReady: true,
    recipients: [
      { recipientId: "r1", label: "Dana", delivery: "link", email: null, status: "open", link: "https://share.example/r1", pin: "4821", sentAt: SENT, expiresAt: null, opens: [], error: null },
      { recipientId: "r2", label: "Lee", delivery: "account", email: "lee@example.com", status: "locked", link: null, pin: null, sentAt: SENT - 3_600_000, expiresAt: null, opens: [SENT + 60_000], error: null },
    ],
  },
  {
    sessionId: "ses_other",
    callId: "call-2",
    title: "",
    documentReady: false,
    recipients: [
      { recipientId: "r3", label: "Kai", delivery: "link", email: null, status: "preparing", link: null, pin: null, sentAt: SENT - 86_400_000, expiresAt: null, opens: [], error: null },
    ],
  },
];

export const waitingAnswersFrames = [
  { id: "waiting-answers", width: 360, direction: "ltr" as const },
  { id: "waiting-answers-narrow", width: 220, direction: "ltr" as const },
  { id: "waiting-answers-rtl", width: 360, direction: "rtl" as const },
];
