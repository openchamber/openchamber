import React from 'react';

import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { resolveProjectContextId, type ProjectRef } from '@/lib/projectContextApi';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useProjectContextStore } from '@/stores/useProjectContextStore';
import { useUIStore } from '@/stores/useUIStore';

type Options = {
  projectRef: ProjectRef | null;
  visible: boolean;
  notesShown: boolean;
  heldNoteIds: ReadonlySet<string>;
  openNote: (noteId: string) => void;
};

export const useKnowledgeNoteRequest = ({ projectRef, visible, notesShown, heldNoteIds, openNote }: Options): void => {
  const { t } = useI18n();
  const request = useUIStore((state) => state.projectKnowledgeNoteRequest);
  const settlingRef = React.useRef<typeof request>(null);
  const projectContextId = resolveProjectContextId(projectRef);
  const held = Boolean(request && heldNoteIds.has(request.noteId));
  const wasVisibleRef = React.useRef(visible);

  React.useEffect(() => {
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (!request) return;
    const pending = () => useUIStore.getState().projectKnowledgeNoteRequest === request;
    const clear = () => {
      if (pending()) useUIStore.getState().clearProjectKnowledgeNoteRequest();
    };
    if (!visible) {
      if (wasVisible) clear();
      return;
    }
    if (!projectRef || request.runtimeKey !== getRuntimeKey() || request.projectContextId !== projectContextId) {
      clear();
      return;
    }
    if (!notesShown) return;
    if (held) {
      openNote(request.noteId);
      clear();
      return;
    }
    if (settlingRef.current === request) return;
    settlingRef.current = request;
    void useProjectContextStore.getState().load(projectRef, { force: true }).catch(() => undefined).then(() => {
      if (!pending()) return;
      const entry = useProjectContextStore.getState().getEntry(projectRef);
      if (entry.notes.some((note) => note.id === request.noteId)) return;
      clear();
      toast.error(t(entry.error
        ? 'rightSidebar.contextNotesTodo.toast.loadNotesFailed'
        : 'rightSidebar.contextNotesTodo.toast.noteMissing'));
    });
  }, [held, notesShown, openNote, projectContextId, projectRef, request, t, visible]);
};
