import type { Part } from "@/lib/opencode/model";

export type UserTextPartState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  text: string;
  expanded: boolean;
  agentMention?: { name: string; token: string };
};

export const userTextPartOf = (id: string, text: string): Part => ({
  id: `part-${id}`,
  sessionID: "ses_user_text",
  messageID: `msg-${id}`,
  type: "text",
  text,
});

const LONG = "Refactor the session list so that the selected row stays visible after a reload, keep the keyboard focus on the row, and make sure the right-to-left layout mirrors the unread dot and the actions. Then run the tests and open a pull request with a short summary.";

export const userTextPartStates: readonly UserTextPartState[] = [
  { id: "parts-user-text-part-short", width: 480, direction: "ltr", text: "Run the tests again", expanded: true },
  { id: "parts-user-text-part-lines", width: 480, direction: "ltr", text: "First line\nSecond line\n\nAfter a blank line", expanded: true },
  { id: "parts-user-text-part-collapsed", width: 480, direction: "ltr", text: LONG, expanded: false },
  { id: "parts-user-text-part-expanded", width: 480, direction: "ltr", text: LONG, expanded: true },
  { id: "parts-user-text-part-agent", width: 480, direction: "ltr", text: "@review check the last commit", expanded: true, agentMention: { name: "review", token: "@review" } },
  { id: "parts-user-text-part-terminal", width: 480, direction: "ltr", text: "Why does this fail?", expanded: true },
  { id: "parts-user-text-part-narrow", width: 200, direction: "ltr", text: LONG, expanded: true },
  { id: "parts-user-text-part-rtl", width: 480, direction: "rtl", text: "شغّل الاختبارات مرة أخرى", expanded: true },
];
