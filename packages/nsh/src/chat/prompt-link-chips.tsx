import { effect, openUrl, signal, Text, untracked } from "nsh";
import type { Accessor, JSX, ViewRef } from "nsh";
import type { PartShell } from "openchamber-native";

import type { InlineLinkedItem } from "@/components/chat/message/normalizeUserDisplayParts";
import { isSameRepositoryItemLink, useOpenTrackerItem } from "@/components/sourceBoard/openTrackerItem";
import { findAttachmentPart, getIssueLinkKind, isTextLikeFile, resolveAttachmentOpenTarget } from "@/lib/messages/attachmentPreview";
import { readContextPart, type ContextPartPayload } from "@/lib/messages/contextParts";
import { buildAgentMentionUrl, parseAgentHref, parseAttachmentHref, parseSkillHref } from "@/lib/messages/inlineMessageLinks";
import type { Part } from "@/lib/opencode/model";
import { appOwnOrigins } from "@/lib/router/appOrigins";
import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import { findSessionLinks, parseSessionLink, sessionLinkKey } from "@/lib/sessionLinks";
import { useRepositoryUrlMatcher } from "@/lib/source-control/repositoryUrlMatcher";
import { useTrackerUrlMatcher } from "@/lib/trackers/matchTrackerUrl";

import { phoneSurface } from "../host/phone-surface";
import { useHook } from "../state/hooks/use-hook";
import { AttachmentCitationChip } from "../ui/attachment-citation-chips";
import { useMobileAppActions } from "../ui/mobile-app-scope";
import { rem } from "../ui/root-size";
import { ReferenceLinkChipButton } from "../ui/reference-link-chip-button";
import { referenceLinkChipsOf } from "../ui/reference-link-chips";
import { SessionMentionChipButton } from "../ui/session-mention-chip-button";
import { sessionMentionChipsOf } from "../ui/session-mention-chips";
import type { PromptContext } from "./message-contexts";
import { openPromptSkill } from "./prompt-skills";
import { openUserFile, userFilePart } from "./UserFile";

export type FileChips = { add: (filename: string, node: ViewRef) => () => void };

export type PromptLinkChips = {
  sessionLinks: string[];
  referenceLinks: string[];
  chip: (href: string, fileChips?: FileChips) => JSX.Element;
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

const namesLink = ({ payload }: PromptContext) =>
  payload.kind === "session" || payload.kind === "session-message" || linkedItemOfPayload(payload) !== null;

export function createPromptLinkChips(directory: Accessor<string | null>) {
  const hooked = useHook(() => ({ urls: useRepositoryUrlMatcher(), trackerUrls: useTrackerUrlMatcher(), openTrackerItem: useOpenTrackerItem() }));
  const mobileActions = useMobileAppActions();
  const skillChip = (skill: string) => (
    <ReferenceLinkChipButton testID="prompt-skill-chip" chip={{ label: skill, title: `$${skill}`, icon: "book-open" }} url="" linkColor
      openTrackerItem={() => openPromptSkill(skill, directory() ?? "")} />
  );
  const fileChip = (filename: string, files: () => readonly PartShell[], shown?: FileChips) => {
    const target = () => {
      const parts = files().map(userFilePart);
      return resolveAttachmentOpenTarget(findAttachmentPart(filename, parts), parts);
    };
    const coversCard = () => {
      const file = findAttachmentPart(filename, files().map(userFilePart));
      if (!file || getIssueLinkKind(file) !== null) return false;
      return file.url ? target()?.kind === "file" : Boolean(file.size) && (isTextLikeFile(file) || file.mime === "application/pdf");
    };
    const drawn = signal<ViewRef | null>(null);
    effect(() => {
      const node = drawn();
      if (!node || !shown || !coversCard()) return;
      return untracked(() => shown.add(filename, node));
    });
    return (
      <AttachmentCitationChip id="prompt-file-chip" filename={filename} openable={target()?.kind === "file"} fontSize={rem(phoneSurface() ? 1 : 0.875)}
        ref={(node) => drawn.set(node)}
        onOpenAttachment={() => {
          if (openUserFile(target(), directory() ?? "")) mobileActions()?.openFiles();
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
  return (contexts: readonly PromptContext[], text: () => string, files: () => readonly PartShell[]): PromptLinkChips => {
    const parts = contexts.filter(namesLink).map(({ part }) => part);
    if (parts.length === 0) return { sessionLinks: NONE, referenceLinks: NONE, chip: (href, shown) => named(href, files, shown) };
    const whole = text();
    const { urls, trackerUrls } = hooked();
    const origins = appOwnOrigins();
    const sessions = sessionMentionChipsOf(parts, { readContextPart, sessionLinkKey });
    const references = referenceLinkChipsOf([whole], parts, urls, trackerUrls, SOURCES);
    const sessionLinks = findSessionLinks(whole, origins).flatMap(({ link, target }) => (sessions.has(sessionLinkKey(target)) ? [link] : []));

    const chip = (href: string, shown?: FileChips) => {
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
      ) : named(href, files, shown);
    };
    return { sessionLinks, referenceLinks: [...references.keys()], chip };
  };
}
