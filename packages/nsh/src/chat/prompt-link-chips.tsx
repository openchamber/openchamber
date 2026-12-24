import type { Accessor, JSX } from "nsh";

import { findWebLinks } from "@/components/chat/composer/referenceLinks";
import type { InlineLinkedItem } from "@/components/chat/message/normalizeUserDisplayParts";
import { isSameRepositoryItemLink, useOpenTrackerItem } from "@/components/sourceBoard/openTrackerItem";
import { readContextPart, type ContextPartPayload } from "@/lib/messages/contextParts";
import type { Part } from "@/lib/opencode/model";
import { appOwnOrigins } from "@/lib/router/appOrigins";
import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import { findSessionLinks, parseSessionLink, sessionLinkKey } from "@/lib/sessionLinks";
import { useRepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { useTrackerUrlMatcher } from "@/lib/trackers/matchTrackerUrl";

import { useHook } from "../state/hooks/use-hook";
import { glueChipPunctuation, type InlineTextNode } from "../ui/attachment-citation-chips";
import { ReferenceLinkChipButton } from "../ui/reference-link-chip-button";
import { referenceLinkChipsOf } from "../ui/reference-link-chips";
import { SessionMentionChipButton } from "../ui/session-mention-chip-button";
import { sessionMentionChipsOf } from "../ui/session-mention-chips";
import type { PromptContext } from "./message-contexts";

export type PromptLinkChips = {
  sessionLinks: string[];
  referenceLinks: string[];
  chip: (href: string) => JSX.Element;
  nodes: (text: string) => InlineTextNode[];
};

const linkedItemOfPayload = (payload: ContextPartPayload | null): InlineLinkedItem | null => {
  switch (payload?.kind) {
    case "repository-issue":
    case "repository-discussion":
    case "change-request":
    case "tracker-item":
      return payload;
    default:
      return null;
  }
};

const SOURCES = { linkedItemOf: (part: Part) => linkedItemOfPayload(part.type === "text" ? readContextPart(part) : null), isSameRepositoryItemLink };

const namesLink = ({ payload }: PromptContext) =>
  payload.kind === "session" || payload.kind === "session-message" || linkedItemOfPayload(payload) !== null;

export function createPromptLinkChips(directory: Accessor<string | null>) {
  const hooked = useHook(() => ({ urls: useRepositoryUrlMatcher(), trackerUrls: useTrackerUrlMatcher(), openTrackerItem: useOpenTrackerItem() }));
  return (contexts: readonly PromptContext[], text: () => string): PromptLinkChips | null => {
    const parts = contexts.filter(namesLink).map(({ part }) => part);
    if (parts.length === 0) return null;
    const whole = text();
    const { urls, trackerUrls } = hooked();
    const origins = appOwnOrigins();
    const sessions = sessionMentionChipsOf(parts, { readContextPart, sessionLinkKey });
    const references = referenceLinkChipsOf([whole], parts, urls, trackerUrls, SOURCES);
    const sessionLinks = findSessionLinks(whole, origins).flatMap(({ link, target }) => (sessions.has(sessionLinkKey(target)) ? [link] : []));
    if (sessionLinks.length === 0 && references.size === 0) return null;

    const chip = (href: string) => {
      const target = parseSessionLink(href, origins);
      const session = target ? sessions.get(sessionLinkKey(target)) : undefined;
      if (target && session) {
        return <SessionMentionChipButton testID="prompt-session-chip" chip={session} target={target}
          openSessionLink={(sessionId, messageId) => void openSessionLink(sessionId, messageId)} />;
      }
      const reference = references.get(href);
      return reference ? (
        <ReferenceLinkChipButton testID="prompt-reference-chip" chip={reference.chip} url={reference.url} effectiveDirectory={directory() ?? undefined}
          openTrackerItem={(url, at, event) => void hooked().openTrackerItem(url, at, event)} />
      ) : null;
    };
    const nodes = (plain: string) => {
      const found = [
        ...findSessionLinks(plain, origins).filter(({ link }) => sessionLinks.includes(link)),
        ...findWebLinks(plain).filter(({ link }) => references.has(link)),
      ].sort((left, right) => left.start - right.start);
      const out: InlineTextNode[] = [];
      let cursor = 0;
      for (const { start, end, link } of found) {
        if (start < cursor) continue;
        if (start > cursor) out.push(plain.slice(cursor, start));
        out.push(() => chip(link));
        cursor = end;
      }
      if (cursor < plain.length) out.push(plain.slice(cursor));
      return glueChipPunctuation(out, "prompt");
    };
    return { sessionLinks, referenceLinks: [...references.keys()], chip, nodes };
  };
}
