import React from 'react';

import type { SessionProjectContextPins } from '@/lib/sessionKnowledgeApi';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { fetchProjectContext, fetchProjectPlan, type ProjectRef } from '@/lib/projectContextApi';
import { useSessionKnowledge } from '@/hooks/useSessionKnowledge';
import { writeSessionKnowledgePin } from '@/stores/useSessionKnowledgeStore';

const NO_PINS: SessionProjectContextPins = { notes: [], plans: [] };

export const usePinAttachLabel = () => {
  const remote = useSessionUIStore((state) => !state.newSessionDraft.open && Boolean(nodeIdOfLocation(state.currentSessionDirectory)));
  const { t } = useI18n();
  return remote ? t('rightSidebar.contextNotesTodo.pin.copy') : t('rightSidebar.contextNotesTodo.pin.attach');
};

export const useSessionKnowledgePins = (project?: ProjectRef | null) => {
  const currentSessionId = useSessionUIStore((state) => state.currentSessionId);
  const currentSessionDirectory = useSessionUIStore((state) => state.currentSessionDirectory);
  const draftOpen = useSessionUIStore((state) => state.newSessionDraft.open);
  const draftPins = useSessionUIStore((state) => state.newSessionDraft.projectContextPins);
  const setDraftProjectContextPin = useSessionUIStore((state) => state.setDraftProjectContextPin);
  const copyPrefix = project && !draftOpen && nodeIdOfLocation(currentSessionDirectory) && !nodeIdOfLocation(project.path)
    ? `hub:${encodeURIComponent(project.id)}:` : '';

  const knowledge = useSessionKnowledge(currentSessionDirectory, currentSessionId, { enabled: !draftOpen }).entry;
  const pins = draftOpen ? draftPins ?? NO_PINS : knowledge?.pinned ?? NO_PINS;

  const togglePin = React.useCallback(async (kind: 'note' | 'plan', id: string, pinned: boolean) => {
    if (draftOpen) {
      setDraftProjectContextPin(kind, id, pinned);
      return true;
    }
    if (!currentSessionId || !currentSessionDirectory) return false;
    let copy: { title: string; body: string } | undefined;
    if (copyPrefix && project && pinned) {
      try {
        if (kind === 'plan') {
          const plan = await fetchProjectPlan(project, id);
          if (!plan) return false;
          copy = { title: plan.title, body: plan.body };
        } else {
          const note = (await fetchProjectContext(project)).notes.find((item) => item.id === id);
          if (!note) return false;
          copy = { title: '', body: note.body };
        }
      } catch { return false; }
    }
    return writeSessionKnowledgePin(currentSessionDirectory, currentSessionId, kind, copyPrefix + id, pinned, copy);
  }, [copyPrefix, currentSessionDirectory, currentSessionId, draftOpen, project, setDraftProjectContextPin]);

  const pinnedNoteIds = React.useMemo(() => visiblePinIds(pins.notes, copyPrefix), [pins.notes, copyPrefix]);
  const pinnedPlanIds = React.useMemo(() => visiblePinIds(pins.plans, copyPrefix), [pins.plans, copyPrefix]);
  return { pinnedNoteIds, pinnedPlanIds, togglePin, copyPin: Boolean(copyPrefix) };
};

const visiblePinIds = (ids: string[], prefix: string) => new Set(ids.filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length)));
