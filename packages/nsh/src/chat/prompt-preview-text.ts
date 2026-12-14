// React's prompt preview text (components/chat/lib/messagePreview.ts getFullText, getPromptPreviewText,
// getMessagePreview) and the prompt navigator's search (lib/promptNavigatorSearch.ts filterPromptEntries),
// on the parts NSH gives a prompt: its whole text and the comments folded into it. messagePreview.ts and
// lib/messages/leadReturnLabel.ts are not in shared-modules.json, so their few lines are repeated here
// over the modules that are; a prompt that is only a diff comment or a file quote shows React's labelled
// summary ("app.ts:12: rename this") instead of the serialized block.
import type { I18nKey, I18nParams } from "@/lib/i18n";
import type { LeadReturn } from "@/lib/leadReturn";
import { readContextPart, type ContextPartPayload } from "@/lib/messages/contextParts";
import type { Part } from "@/lib/opencode/model";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import { readSourceControlProvider, type SourceControlDescriptorOf } from "@/lib/source-control/providers/registry";
import { formatChangeRequestReference } from "@/lib/source-control/providers/terminology";

export type Translate = (key: I18nKey, params?: I18nParams) => string;

type TextPartLike = Part & { type: "text"; text: string };

const isTextPart = (part: Part): part is TextPartLike => part.type === "text" && typeof part.text === "string";

/** React's getFullText: every text part, joined by newlines. */
export function getFullText(parts: readonly Part[]): string {
  return parts.filter(isTextPart).map((part) => part.text).join("\n");
}

const basename = (path: string): string => {
  const segments = path.split("/").filter(Boolean);
  return segments[segments.length - 1] ?? path;
};

// lib/messages/leadReturnLabel.ts.
const awayLabel = (minutes: number, t: Translate): string => {
  if (minutes < 60) return t("common.relative.minutesAgoCompact", { count: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 48) return t("common.relative.hoursAgoCompact", { count: hours });
  return t("common.relative.daysAgoCompact", { count: Math.round(hours / 24) });
};
const leadReturnLabel = ({ awayMinutes, turns, atLeast }: LeadReturn, t: Translate): string => t(
  atLeast ? "chat.message.context.leadReturnAtLeast" : "chat.message.context.leadReturn",
  { duration: awayLabel(awayMinutes, t), count: turns },
);

const contextSummary = (payload: ContextPartPayload, t: Translate, descriptorOf: SourceControlDescriptorOf): string => {
  const changeRequestTermOf = (provider: string | undefined) => descriptorOf(provider).terminology.changeRequest;
  switch (payload.kind) {
    case "code-comment": {
      const file = basename(payload.fileLabel);
      return payload.startLine === payload.endLine
        ? t("chat.message.context.codeCommentLine", { file, line: payload.startLine })
        : t("chat.message.context.codeComment", { file, start: payload.startLine, end: payload.endLine });
    }
    case "terminal":
      return t("chat.message.terminalContext", { terminal: payload.terminalLabel, start: payload.startLine, end: payload.endLine });
    case "browser-annotation":
      return t("chat.message.context.browserAnnotation", { page: payload.pageUrl });
    case "pr-comment":
      return t(changeRequestCopy("chat.message.context.prComment", changeRequestTermOf(payload.provider)), { label: payload.label });
    case "pr-check":
      return t(changeRequestCopy("chat.message.context.prCheck", changeRequestTermOf(payload.provider)), { label: payload.label });
    case "file-quote": {
      const file = basename(payload.fileLabel);
      if (payload.startLine == null || payload.endLine == null) return t("chat.message.context.fileQuote", { file });
      return payload.startLine === payload.endLine
        ? t("chat.message.context.codeCommentLine", { file, line: payload.startLine })
        : t("chat.message.context.codeComment", { file, start: payload.startLine, end: payload.endLine });
    }
    case "chat-quote":
      return t("chat.message.context.chatQuote");
    case "repository-issue":
    case "repository-discussion":
      return `#${payload.number} ${payload.title}`;
    case "change-request":
      return `${formatChangeRequestReference(descriptorOf(payload.provider), payload.number)} ${payload.title}`;
    case "tracker-item":
      return `${payload.identifier} ${payload.title}`;
    case "guest-issue":
    case "guest-pr":
      return `${payload.id} ${payload.title}`;
    case "session":
      return payload.title;
    case "session-message":
      return payload.excerpt;
    case "shared-page":
      return payload.title || payload.host;
    case "lead-return":
      return leadReturnLabel(payload, t);
  }
};

const contextBody = (payload: ContextPartPayload): string => {
  switch (payload.kind) {
    case "code-comment":
      return payload.code;
    case "terminal":
      return payload.output;
    case "browser-annotation":
      return payload.prompt;
    case "pr-comment":
      return payload.body;
    case "pr-check":
      return payload.output;
    case "file-quote":
    case "chat-quote":
      return payload.quote;
    case "repository-issue":
    case "repository-discussion":
    case "change-request":
    case "tracker-item":
    case "guest-issue":
    case "guest-pr":
    case "session":
    case "session-message":
    case "shared-page":
    case "lead-return":
      return "";
  }
};

const contextPreview = (payload: ContextPartPayload, t: Translate, descriptorOf: SourceControlDescriptorOf): string => {
  const summary = contextSummary(payload, t, descriptorOf);
  const comment = "text" in payload ? payload.text.trim() : "";
  const detail = comment.length > 0 ? comment : contextBody(payload).trim();
  return detail.length > 0 ? `${summary}: ${detail}` : summary;
};

/** React's getPromptPreviewText: the typed text, else the comments' labelled summaries, else every text. */
export function getPromptPreviewText(parts: readonly Part[], t?: Translate, descriptorOf: SourceControlDescriptorOf = readSourceControlProvider): string {
  const typed = parts
    .filter(isTextPart)
    .filter((part) => readContextPart(part) === null)
    .map((part) => part.text.trim())
    .filter((text) => text.length > 0);
  if (typed.length > 0) return typed.join("\n");
  if (t) {
    const contextLines = parts
      .map((part) => readContextPart(part))
      .filter((payload): payload is ContextPartPayload => payload !== null)
      .map((payload) => contextPreview(payload, t, descriptorOf))
      .filter((line) => line.length > 0);
    if (contextLines.length > 0) return contextLines.join(" · ");
  }
  return getFullText(parts);
}

/** React's getMessagePreview: one line, cut at `maxLength` with an ellipsis. */
export function getMessagePreview(parts: readonly Part[], maxLength = 80, t?: Translate, descriptorOf: SourceControlDescriptorOf = readSourceControlProvider): string {
  const singleLine = getPromptPreviewText(parts, t, descriptorOf).replace(/\n/g, " ");
  return singleLine.length > maxLength ? `${singleLine.slice(0, maxLength)}…` : singleLine;
}

/** React's filterPromptEntries: a prompt matches when its whole text holds the query. */
export function filterPromptEntries<T extends { turnId: string }>(entries: T[], previewsByTurnId: Map<string, Part[]>, rawQuery: string): T[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return entries;
  return entries.filter((entry) => getFullText(previewsByTurnId.get(entry.turnId) ?? []).toLowerCase().includes(query));
}
