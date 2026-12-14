const summary = "  Theme: Dark \n  Density: Compact  ";
const deliverySummary = "Send the review notes to the project maintainer";

export const pageAskStatusStates = [
  { id: "waiting", ask: { kind: "waiting" } },
  {
    id: "answered-summary",
    ask: { kind: "answered", summary, data: { theme: "Dark", density: "Compact" } },
  },
  { id: "answered-in-chat", ask: { kind: "answered-in-chat" } },
  { id: "chat-sent-earlier", ask: { kind: "chat-sent-earlier" } },
  { id: "declined", ask: { kind: "declined" } },
  { id: "unanswered", ask: { kind: "unanswered" } },
  { id: "not-drawn", ask: { kind: "not-drawn" } },
  {
    id: "undelivered",
    ask: { kind: "answered", summary: deliverySummary, data: { instruction: deliverySummary }, undelivered: true },
  },
  { id: "unknown-kind", ask: { kind: "show" } },
] as const;
