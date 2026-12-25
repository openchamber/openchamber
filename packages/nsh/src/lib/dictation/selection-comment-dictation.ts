import { signal, untracked } from "nsh";

import { createSelectionCommentDictationKey, endSelectionCommentDictation } from "@/components/chat/message/selectionCommentDictation";

import type { SelectionCommentDictation } from "../../ui/text-selection-menu";

export function selectionCommentDictation(): SelectionCommentDictation {
  const key = signal(createSelectionCommentDictationKey());
  return {
    get dictationKey() {
      return key();
    },
    startDictationScope: () => key.set(createSelectionCommentDictationKey()),
    closeDictation: () => endSelectionCommentDictation(untracked(key)),
    adoptDictation: (adopted) => key.set(adopted),
  };
}
