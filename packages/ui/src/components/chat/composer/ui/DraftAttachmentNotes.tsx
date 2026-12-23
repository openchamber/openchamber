import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { formatFileSize } from '@/lib/fileSize';
import { useI18n } from '@/lib/i18n';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { attachmentIdOf, isSessionDraftNoteHeldHere, useSessionDraftsStore, type SessionDraftAttachmentNote } from '@/stores/useSessionDraftsStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';

const NO_NOTES: readonly SessionDraftAttachmentNote[] = [];

const noteText = (note: SessionDraftAttachmentNote, t: ReturnType<typeof useI18n>['t']): string => {
  if (note.reason === 'too-large') {
    return note.filename ? t('chat.draftAttachmentNote.tooLarge', { file: note.filename }) : t('chat.draftAttachmentNote.tooLargeUnnamed');
  }
  return note.filename ? t('chat.draftAttachmentNote.machineBound', { file: note.filename }) : t('chat.draftAttachmentNote.machineBoundUnnamed');
};

export const DraftAttachmentNotes: React.FC = React.memo(() => {
  const { t } = useI18n();
  const draftId = useSessionUIStore((state) => (state.newSessionDraft?.open ? state.newSessionDraft.workDraftId ?? null : null));
  const notes = useSessionDraftsStore((state) => (
    draftId && state.runtimeKey === getRuntimeKey()
      ? state.drafts.find((draft) => draft.id === draftId)?.attachmentNotes ?? NO_NOTES
      : NO_NOTES
  ));
  const attachedFiles = useInputStore((state) => state.attachedFiles);
  const missing = notes.filter((note) => !(draftId && isSessionDraftNoteHeldHere(draftId, note.id))
    && !attachedFiles.some((file) => attachmentIdOf(file) === note.id || (file.filename === note.filename && file.size === note.size)));
  if (missing.length === 0) return null;
  return (
    <div className="border-b border-edge">
      {missing.map((note) => {
        const size = formatFileSize(note.size);
        return (
          <div key={note.id} className="flex min-h-8 items-start gap-2 py-1.5 ps-3 pe-3">
            <Icon name="attachment-2" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 typography-meta text-muted-foreground [overflow-wrap:anywhere]" title={noteText(note, t)}>
              {noteText(note, t)}
            </span>
            {size ? <span className="shrink-0 typography-meta text-muted-foreground tabular-nums">{size}</span> : null}
          </div>
        );
      })}
    </div>
  );
});

DraftAttachmentNotes.displayName = 'DraftAttachmentNotes';
