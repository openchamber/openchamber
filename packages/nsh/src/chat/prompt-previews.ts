// The prompts the Conversation Timeline and the prompt navigator list. React builds both from the
// loaded message records (foldPromptEntries, buildPromptPreviewsByTurnId in
// components/chat/lib/promptPreviews.ts): each prompt with the synthetic comments folded into it, and
// a prompt counts when it has a non-text part or a text part with words. NSH's shells carry each user
// text part's one-line preview, not its body, which stays in Rust: the shells say which prompts there
// are and when, the whole text comes from Transcript.promptTexts and the comments from the column's
// contextsOf (chat/message-contexts.ts), and the rows are drawn with React's preview formatter
// (chat/prompt-preview-text.ts).
import type { Part, TextPart } from "@/lib/opencode/model";

import { translateUi } from "../lib/i18n/ui-translate";
import { getFullText, getMessagePreview } from "./prompt-preview-text";

type ShellPart = { readonly id: string; readonly kind: string; readonly preview?: string | null };
type ShellMessage = { readonly id: string; readonly role: string; readonly created: number; readonly parts: readonly ShellPart[]; readonly promptOriginSessionId?: string | null };

/** A prompt as the shells give it: `text` is its preview, `readable` whether it has words or a file. */
export type PromptPreview = { readonly id: string; readonly created: number; readonly text: string; readonly readable: boolean; readonly fromSession: boolean };

/** A prompt with its parts as React's folded record holds them: the comments, then the whole text. */
export type PromptEntry = { readonly id: string; readonly created: number; readonly parts: Part[]; readonly fromSession: boolean };

const TIMELINE_PREVIEW_LENGTH = 80;

const readable = (parts: readonly ShellPart[]) =>
  parts.some((part) => part.kind !== "text" || (part.preview ?? "").trim().length > 0);

/** Every prompt among `messages`, oldest first, with whether its own parts make it readable. */
export function promptPreviewsOf(messages: readonly ShellMessage[]): PromptPreview[] {
  const prompts: PromptPreview[] = [];
  for (const message of messages) {
    if (message.role !== "user") continue;
    const text = message.parts.flatMap((part) => part.kind === "text" && part.preview ? [part.preview] : []).join("\n");
    prompts.push({ id: message.id, created: message.created, text, readable: readable(message.parts), fromSession: Boolean(message.promptOriginSessionId) });
  }
  return prompts;
}

export const samePromptPreviews = (a: readonly PromptPreview[], b: readonly PromptPreview[]) =>
  a.length === b.length && a.every((prompt, at) =>
    prompt.id === b[at].id && prompt.text === b[at].text && prompt.created === b[at].created && prompt.readable === b[at].readable && prompt.fromSession === b[at].fromSession);

/** React's foldPromptEntries: each prompt with its comments and whole text, kept when either has something to show. */
export function promptEntriesOf(
  sessionId: string,
  prompts: readonly PromptPreview[],
  wholeTexts: ReadonlyMap<string, string>,
  contextsOf: (messageId: string) => readonly { readonly part: TextPart }[],
): PromptEntry[] {
  const entries: PromptEntry[] = [];
  for (const prompt of prompts) {
    const contexts = contextsOf(prompt.id);
    if (!prompt.readable && contexts.length === 0) continue;
    const text: TextPart = { id: `${prompt.id}:text`, sessionID: sessionId, messageID: prompt.id, type: "text", text: wholeTexts.get(prompt.id) ?? prompt.text };
    entries.push({ id: prompt.id, created: prompt.created, parts: [...contexts.map((context) => context.part), text], fromSession: prompt.fromSession });
  }
  return entries;
}

/** React's promptPreviewsByTurnId: a prompt's turn is its message. */
export function promptRailOf(all: readonly PromptEntry[], promptsAreOwn: boolean) {
  const entries = all.filter((entry, at) => at === 0 || promptsAreOwn || !entry.fromSession);
  const promptPreviewsByTurnId = new Map<string, Part[]>(entries.map((entry) => [entry.id, entry.parts]));
  return { promptTurnIds: entries.map((entry) => entry.id), promptPreviewsByTurnId };
}

/** React's usePromptRail railActiveTurnId: the active turn, else the nearest earlier turn with a prompt. */
export function railActiveTurnId(activeTurnId: string | null, turnIds: readonly string[], hasPrompt: (turnId: string) => boolean): string | null {
  if (!activeTurnId || hasPrompt(activeTurnId)) return activeTurnId;
  for (let index = turnIds.indexOf(activeTurnId) - 1; index >= 0; index -= 1) {
    if (hasPrompt(turnIds[index])) return turnIds[index];
  }
  return null;
}

/** The Timeline's row: React's getFullText for its search and getMessagePreview (80 characters) for its line. */
export function timelinePromptOf(entry: PromptEntry) {
  return { id: entry.id, created: entry.created, fullText: getFullText(entry.parts), preview: getMessagePreview(entry.parts, TIMELINE_PREVIEW_LENGTH, translateUi) };
}
