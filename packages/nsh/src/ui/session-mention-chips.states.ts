import type { SessionLinkTarget } from "@/lib/sessionLinks";

export type SessionMentionReference =
  | { kind: "session"; sessionId: string; title: string }
  | { kind: "session-message"; sessionId: string; messageId: string; sessionTitle: string; excerpt: string };

export type SessionMentionChipsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  vscode?: boolean;
  text: string;
  references: readonly SessionMentionReference[];
  links: readonly { start: number; end: number; target: SessionLinkTarget }[];
};

const SESSION = "openchamber://session/ses_badge01";
const MESSAGE = "openchamber://session/ses_badge01?message=msg_42";
const OTHER = "openchamber://session/ses_other99";

const plan: SessionMentionReference = { kind: "session", sessionId: "ses_badge01", title: "Badge rework" };
const quote: SessionMentionReference = {
  kind: "session-message", sessionId: "ses_badge01", messageId: "msg_42", sessionTitle: "Badge rework",
  excerpt: "Count archived sessions once the list reloads, not on every event that touches the sidebar",
};

const rangesOf = (text: string, links: readonly [string, SessionLinkTarget][]) => links.map(([link, target]) => {
  const start = text.indexOf(link);
  return { start, end: start + link.length, target };
});

const state = (
  id: string,
  text: string,
  references: readonly SessionMentionReference[],
  links: readonly [string, SessionLinkTarget][],
  width = 360,
  direction: "ltr" | "rtl" = "ltr",
): SessionMentionChipsState => ({ id, width, direction, text, references, links: rangesOf(text, links) });

const sessionTarget: SessionLinkTarget = { sessionId: "ses_badge01", messageId: null };
const messageTarget: SessionLinkTarget = { sessionId: "ses_badge01", messageId: "msg_42" };
const otherTarget: SessionLinkTarget = { sessionId: "ses_other99", messageId: null };

export const sessionMentionChipsStates: readonly SessionMentionChipsState[] = [
  state("mention-plain", "No links in this message.", [plan], []),
  state("mention-session", `See ${SESSION} for the plan.`, [plan], [[SESSION, sessionTarget]]),
  state("mention-message", `As said in ${MESSAGE}, keep it.`, [quote], [[MESSAGE, messageTarget]]),
  state("mention-both", `${SESSION} and ${MESSAGE}`, [plan, quote], [[SESSION, sessionTarget], [MESSAGE, messageTarget]]),
  state("mention-unknown", `Unrelated ${OTHER} stays a link.`, [plan], [[OTHER, otherTarget]]),
  state("mention-no-chips", `See ${SESSION} for the plan.`, [], [[SESSION, sessionTarget]]),
  { ...state("mention-vscode", `See ${SESSION} for the plan.`, [plan], [[SESSION, sessionTarget]]), vscode: true },
  state("mention-empty", "", [plan], []),
  state("mention-narrow", `A long sentence that wraps before ${MESSAGE} and goes on after it.`, [quote], [[MESSAGE, messageTarget]], 180),
  state("mention-rtl", `راجع ${SESSION} للخطة.`, [{ ...plan, title: "إعادة تصميم الشارة" }], [[SESSION, sessionTarget]], 360, "rtl"),
];
