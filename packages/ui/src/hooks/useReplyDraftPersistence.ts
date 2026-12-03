import React from 'react';
import type { UiBlockReplyDraft } from '@/components/chat/uiBlocks/answer';

export type ReplyDraftStorage = {
  load: () => UiBlockReplyDraft | undefined;
  save: (draft: UiBlockReplyDraft | null) => void;
};

type DraftState = {
  values: UiBlockReplyDraft['values'];
  chosen: ReadonlyMap<string, string | null>;
  notes: ReadonlyMap<string, string>;
  fieldNotes: ReadonlyMap<string, string>;
  note: string;
};

export function useReplyDraftPersistence(
  draft: ReplyDraftStorage | undefined,
  { values, chosen, notes, fieldNotes, note }: DraftState,
  sent: boolean,
  answered: boolean,
) {
  React.useLayoutEffect(() => {
    if (!draft) return;
    if (answered || (!chosen.size && !notes.size && !fieldNotes.size && !note && !Object.keys(values).length)) {
      draft.save(null);
    } else if (!sent) {
      draft.save({ chosen: [...chosen], notes: [...notes], fieldNotes: [...fieldNotes], note, values });
    }
  }, [draft, chosen, notes, fieldNotes, note, values, sent, answered]);
}
