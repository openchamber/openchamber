import { context } from "nsh";

import type { ContextPartPayload } from "@/lib/messages/contextParts";
import { sessionMentionChip, type SessionMentionChip } from "@/lib/messages/sessionMentionChip";
import type { Part } from "@/lib/opencode/model";
import type { SessionLinkTarget } from "@/lib/sessionLinks";

import type { InlineTextNode } from "./attachment-citation-chips";
import { SessionMentionChipButton } from "./session-mention-chip-button";

export type SessionMentionChips = ReadonlyMap<string, SessionMentionChip>;

export type SessionLinkRange = { readonly start: number; readonly end: number; readonly target: SessionLinkTarget };

export type SessionMentionSources = {
  isVSCodeRuntime?: boolean;
  readContextPart?: (part: Part) => ContextPartPayload | null;
  sessionLinkKey?: (target: SessionLinkTarget) => string;
};

export type SessionMentionLinks = {
  findSessionLinks: (text: string) => readonly SessionLinkRange[];
  sessionLinkKey: (target: SessionLinkTarget) => string;
  onOpenSessionLink?: (sessionId: string, messageId: string | null) => void;
};

const NO_CHIPS: SessionMentionChips = new Map();

export function sessionMentionChipsOf(parts: readonly Part[], sources: SessionMentionSources = {}): SessionMentionChips {
  const read = sources.readContextPart;
  const key = sources.sessionLinkKey;
  if (sources.isVSCodeRuntime || !read || !key) return NO_CHIPS;
  let chips: Map<string, SessionMentionChip> | null = null;
  for (const part of parts) {
    const payload = read(part);
    if (payload?.kind !== "session" && payload?.kind !== "session-message") continue;
    chips ??= new Map();
    chips.set(key({ sessionId: payload.sessionId, messageId: payload.messageId ?? null }), sessionMentionChip(payload));
  }
  return chips ?? NO_CHIPS;
}

export const SessionMentionChipsContext = context<SessionMentionChips>(NO_CHIPS);

export function withSessionMentionChips(
  text: string,
  chips: SessionMentionChips,
  keyPrefix: string,
  links?: SessionMentionLinks,
): InlineTextNode[] {
  if (chips.size === 0 || !links) return [text];
  const nodes: InlineTextNode[] = [];
  let cursor = 0;
  for (const range of links.findSessionLinks(text)) {
    const chip = chips.get(links.sessionLinkKey(range.target));
    if (!chip) continue;
    if (range.start > cursor) nodes.push(text.slice(cursor, range.start));
    nodes.push(() => <SessionMentionChipButton testID={`${keyPrefix}-${range.start}`} chip={chip} target={range.target}
      openSessionLink={links.onOpenSessionLink} />);
    cursor = range.end;
  }
  if (cursor === 0) return [text];
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}
