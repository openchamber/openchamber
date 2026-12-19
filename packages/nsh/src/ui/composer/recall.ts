import { effect, untracked } from "nsh";

import { withMissingCitations } from "@/lib/attachmentIdentity";

import type { Attachment } from "./attachments";
import type { DraftHistory, HistoryDraft } from "./history";

type RecallOptions = {
  history: DraftHistory;
  draft: () => string;
  attachments: () => readonly Attachment[];
  shell: () => boolean;
  hasComments: () => boolean;
  caretEdge: () => { start: boolean; end: boolean };
};

export function createRecall({ history, draft, attachments, shell, hasComments, caretEdge }: RecallOptions) {
  let shown: HistoryDraft | null = null;

  effect(() => {
    const text = draft();
    if (!shown || untracked(shell) || text === shown.text) return;
    shown = null;
    history.reset();
  });

  const unchanged = () => {
    const files = attachments();
    if (!history.browsing()) return draft() === "" && files.length === 0;
    return shown?.text === draft() && shown.attachments.length === files.length
      && shown.attachments.every((file, index) => file === files[index]);
  };

  return {
    takesKey(edge: "start" | "end"): boolean {
      if (!history.hasEntries()) return false;
      const at = caretEdge();
      if (shell()) return draft() === "" || at[edge];
      return !hasComments() && unchanged() && (at.start || at.end);
    },
    show({ text, attachments: files }: HistoryDraft): HistoryDraft {
      shown = { text: withMissingCitations(text, files).replace(/\r\n?/g, "\n"), attachments: files };
      return shown;
    },
  };
}
