import { effect, signal, Text, untracked } from "nsh";
import type { Accessor, JSX, ViewRef } from "nsh";
import type { PartShell } from "openchamber-native";

import { normalizeUserDisplayParts, type InlineLinkedItem } from "@/components/chat/message/normalizeUserDisplayParts";
import { isSameRepositoryItemLink } from "@/components/sourceBoard/openTrackerItem";
import { getIssueLinkKind } from "@/lib/messages/attachmentPreview";
import { readContextPart, type ContextPartPayload } from "@/lib/messages/contextParts";
import { buildAgentMentionUrl, parseAgentHref, parseAttachmentHref, parseSkillHref } from "@/lib/messages/inlineMessageLinks";
import type { FilePart, Part } from "@/lib/opencode/model";
import { appOwnOrigins } from "@/lib/router/appOrigins";
import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import { findSessionLinks, parseSessionLink, sessionLinkKey } from "@/lib/sessionLinks";

import { openUrl } from "../host/open-url";
import { touchType } from "../host/touch-type";
import { AttachmentCitationChip } from "../ui/attachment-citation-chips";
import { chatText, rem } from "../ui/root-size";
import { ReferenceLinkChipButton } from "../ui/reference-link-chip-button";
import { referenceLinkChipsOf } from "../ui/reference-link-chips";
import { SessionMentionChipButton } from "../ui/session-mention-chip-button";
import { sessionMentionChipsOf } from "../ui/session-mention-chips";
import { trackerItemEvent } from "../ui/tracker-item-event";
import type { OpenPromptLink } from "./LinkCard";
import { createLinkedItems } from "./linked-item";
import type { PromptContext } from "./message-contexts";
import { openPromptSkill } from "./prompt-skills";
import { canOpenPromptFile, promptFileNamed, userFilePart, type OpenPromptFile } from "./prompt-file-preview";

export type FileChips = { add: (filename: string, node: ViewRef) => () => void };

export type PromptLinkChips = {
  sessionLinks: string[];
  referenceLinks: string[];
  chip: (href: string, fileChips?: FileChips) => JSX.Element;
  cards: readonly FilePart[];
  openCard: OpenPromptLink;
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

const NONE: string[] = [];
const NO_CARDS: readonly FilePart[] = [];

const promptTextSize = () => (touchType() ? rem(1) : chatText(14));

const namesLink = ({ payload }: PromptContext) =>
  payload.kind === "session" || payload.kind === "session-message" || linkedItemOfPayload(payload) !== null;

export function createPromptLinkChips(directory: Accessor<string | null>, openFile?: OpenPromptFile) {
  const linkedItems = createLinkedItems(directory);
  const skillChip = (skill: string) => (
    <ReferenceLinkChipButton testID="prompt-skill-chip" chip={{ label: skill, title: `$${skill}`, icon: "book-open" }} url="" linkColor fontSize={promptTextSize()}
      openTrackerItem={() => openPromptSkill(skill, directory() ?? "")} />
  );
  const fileChip = (filename: string, files: () => readonly PartShell[], shown?: FileChips) => {
    const file = () => promptFileNamed(filename, files());
    const openable = () => {
      const named = file();
      return named !== undefined && canOpenPromptFile(named);
    };
    const coversCard = () => {
      const named = file();
      return named !== undefined && getIssueLinkKind(userFilePart(named)) === null && canOpenPromptFile(named);
    };
    const drawn = signal<ViewRef | null>(null);
    effect(() => {
      const node = drawn();
      if (!node || !shown || !coversCard()) return;
      return untracked(() => shown.add(filename, node));
    });
    return (
      <AttachmentCitationChip id="prompt-file-chip" filename={filename} openable={openable()} fontSize={promptTextSize()}
        ref={(node) => drawn.set(node)}
        onOpenAttachment={() => {
          const named = file();
          if (named) openFile?.(named, files());
        }} />
    );
  };
  const named = (href: string, files: () => readonly PartShell[], shown?: FileChips) => {
    const agent = parseAgentHref(href);
    if (agent !== null) {
      return <Text testID="prompt-agent" role="link" class="cursor-pointer text-primary hover:underline" onPress={() => void openUrl(buildAgentMentionUrl(agent))}>{`@${agent}`}</Text>;
    }
    const skill = parseSkillHref(href);
    if (skill !== null) return skillChip(skill);
    const file = parseAttachmentHref(href);
    return file ? fileChip(file.filename, files, shown) : null;
  };
  const openCard: OpenPromptLink = (url, event) => linkedItems.open(url, trackerItemEvent(event));
  const cardsOf = (contexts: readonly PromptContext[], inText: ReadonlySet<Part>) => {
    const parts = contexts.flatMap(({ part }) => (inText.has(part) ? [] : [part]));
    const { descriptorOf } = linkedItems.urls();
    return normalizeUserDisplayParts(parts, (provider) => descriptorOf(provider ?? "")).filter((part): part is FilePart => part.type === "file");
  };
  return (contexts: readonly PromptContext[], text: () => string, files: () => readonly PartShell[]): PromptLinkChips => {
    const parts = contexts.filter(namesLink).map(({ part }) => part);
    if (parts.length === 0) {
      const cards = contexts.length > 0 ? cardsOf(contexts, new Set()) : NO_CARDS;
      return { sessionLinks: NONE, referenceLinks: NONE, chip: (href, shown) => named(href, files, shown), cards, openCard };
    }
    const whole = text();
    const urls = linkedItems.urls();
    const trackerUrls = linkedItems.trackerUrls();
    const origins = appOwnOrigins();
    const sessions = sessionMentionChipsOf(parts, { readContextPart, sessionLinkKey });
    const references = referenceLinkChipsOf([whole], parts, urls, trackerUrls, SOURCES);
    const sessionLinks = findSessionLinks(whole, origins).flatMap(({ link, target }) => (sessions.has(sessionLinkKey(target)) ? [link] : []));

    const chip = (href: string, shown?: FileChips) => {
      const target = parseSessionLink(href, origins);
      const session = target ? sessions.get(sessionLinkKey(target)) : undefined;
      if (target && session) {
        return <SessionMentionChipButton testID="prompt-session-chip" chip={session} target={target} fontSize={promptTextSize()}
          openSessionLink={(sessionId, messageId) => void openSessionLink(sessionId, messageId)} />;
      }
      const reference = references.get(href);
      return reference ? (
        <ReferenceLinkChipButton testID="prompt-reference-chip" chip={reference.chip} url={reference.url} effectiveDirectory={directory() ?? undefined} fontSize={promptTextSize()}
          openTrackerItem={(url, _directory, event) => linkedItems.open(url, event)} />
      ) : named(href, files, shown);
    };
    const cards = cardsOf(contexts, new Set([...references.values()].map(({ part }) => part)));
    return { sessionLinks, referenceLinks: [...references.keys()], chip, cards, openCard };
  };
}
