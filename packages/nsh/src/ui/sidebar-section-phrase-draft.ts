import { computed, effect, keymap, signal } from "nsh";

export function useSectionPhraseDraft(cancel: () => void) {
  const phraseDraft = signal<string | null>(null);
  const writingPhrase = computed(() => phraseDraft() !== null);
  effect(() => {
    if (!writingPhrase()) return;
    return keymap.bind("escape", cancel, { when: "always", overFocused: true });
  });
  return { phraseDraft, writingPhrase };
}
