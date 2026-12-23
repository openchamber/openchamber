import { effect, untracked } from "nsh";

import { withMissingCitations } from "@/lib/attachmentIdentity";

import type { Attachment } from "./attachments";
import type { DraftHistory, HistoryDraft } from "./history";

const EARLY_UP_MS = 10_000;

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
      if (!history.hasEntries() && !history.loading()) return false;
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

type EarlyRecallOptions = {
  history: DraftHistory;
  draft: () => string;
  focused: () => boolean;
  takesUp: () => boolean;
  recall: (step: -1 | 1) => boolean;
};

export function recallOncePromptsLoad({ history, draft, focused, takesUp, recall }: EarlyRecallOptions) {
  let earlyUps: { count: number; at: number; identity: string } | null = null;

  effect(() => {
    if (history.loading()) return;
    const early = earlyUps;
    earlyUps = null;
    untracked(() => {
      if (!early || early.identity !== history.identity() || Date.now() - early.at > EARLY_UP_MS || !takesUp()) return;
      for (let step = 0; step < early.count; step += 1) recall(-1);
    });
  });
  effect(() => {
    if (draft() !== "" || !focused()) earlyUps = null;
  });

  return (step: -1 | 1): boolean => {
    if (!history.loading() || draft() !== "") return recall(step);
    if (step === 1) {
      if (earlyUps && --earlyUps.count === 0) earlyUps = null;
      return false;
    }
    const identity = history.identity();
    earlyUps = { count: (earlyUps?.identity === identity ? earlyUps.count : 0) + 1, at: Date.now(), identity };
    return false;
  };
}
