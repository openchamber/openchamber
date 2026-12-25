import { signal } from "nsh";
import type { MessageShell } from "openchamber-native";

import { pendingPrompts } from "../chat/pending-prompts";
import { promptPreviewsOf, samePromptPreviews, type PromptPreview } from "../chat/prompt-previews";
import type { TranscriptSource } from "../sources/transcript-source";

export function createTranscriptPrompts(source: TranscriptSource) {
  const previews = signal<readonly PromptPreview[]>([]);
  const shownPreviews = signal<readonly PromptPreview[]>([]);
  // The whole texts, read over the bridge once per prompt set (promptPreviews only changes with it).
  let textsFor: { prompts: readonly PromptPreview[]; pending: ReturnType<typeof pendingPrompts>; texts: ReadonlyMap<string, string> } | null = null;

  // A prompt's text can change while its row does not (the row keeps only whether it is blank).
  const publish = (messages: readonly MessageShell[], projected: Parameters<typeof promptPreviewsOf>[0] | undefined) => {
    const next = promptPreviewsOf(messages);
    if (!samePromptPreviews(next, previews())) previews.set(next);
    const shown = projected ? promptPreviewsOf(projected) : previews();
    if (!samePromptPreviews(shown, shownPreviews())) shownPreviews.set(shown);
  };

  const texts = (): ReadonlyMap<string, string> => {
    const current = previews();
    const pending = pendingPrompts();
    if (textsFor?.prompts !== current || textsFor.pending !== pending) textsFor = { prompts: current, pending, texts: new Map((source.promptTexts?.() ?? []).map((prompt) => [prompt.id, prompt.text])) };
    return textsFor.texts;
  };

  return { previews, shownPreviews, publish, texts };
}
