import React from 'react';
import { create } from 'zustand';

import {
  fetchSessionKnowledgeSummary,
  setSessionProjectContextPin,
  type SessionProjectContextPins,
} from '@/lib/sessionKnowledgeApi';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { fetchProjectContext, fetchProjectPlan, type ProjectRef } from '@/lib/projectContextApi';

const NO_PINS: SessionProjectContextPins = { notes: [], plans: [] };

const sessionKey = (directory: string | null, sessionId: string | null): string => `${getRuntimeKey()}\0${directory ?? ''}\0${sessionId ?? ''}`;

type SessionPinsEntry = { pins: SessionProjectContextPins; revision: number };

const usePinsStore = create<{ bySession: Record<string, SessionPinsEntry> }>(() => ({ bySession: {} }));

const revisionOf = (key: string): number => usePinsStore.getState().bySession[key]?.revision ?? 0;
const writePins = (key: string, pins: SessionProjectContextPins, revision: number) => {
  usePinsStore.setState((state) => ({ bySession: { ...state.bySession, [key]: { pins, revision } } }));
};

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
  const key = sessionKey(currentSessionDirectory, currentSessionId);
  const copyPrefix = project && !draftOpen && nodeIdOfLocation(currentSessionDirectory) && !nodeIdOfLocation(project.path)
    ? `hub:${encodeURIComponent(project.id)}:` : '';

  React.useEffect(() => {
    if (draftOpen) return;
    let cancelled = false;
    const startedAt = revisionOf(key);
    void fetchSessionKnowledgeSummary(currentSessionDirectory, currentSessionId).then((summary) => {
      if (cancelled || revisionOf(key) !== startedAt) return;
      writePins(key, { notes: summary.notes.map((note) => note.id), plans: summary.plans.map((plan) => plan.id) }, startedAt);
    });
    return () => { cancelled = true; };
  }, [currentSessionDirectory, currentSessionId, draftOpen, key]);

  const storedPins = usePinsStore((state) => state.bySession[key]?.pins ?? NO_PINS);
  const pins = draftOpen ? draftPins ?? NO_PINS : storedPins;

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
    const next = await setSessionProjectContextPin(currentSessionDirectory, currentSessionId, kind, copyPrefix + id, pinned, copy);
    if (!next) return false;
    writePins(key, next, revisionOf(key) + 1);
    return true;
  }, [copyPrefix, currentSessionDirectory, currentSessionId, draftOpen, key, project, setDraftProjectContextPin]);

  const pinnedNoteIds = React.useMemo(() => visiblePinIds(pins.notes, copyPrefix), [pins.notes, copyPrefix]);
  const pinnedPlanIds = React.useMemo(() => visiblePinIds(pins.plans, copyPrefix), [pins.plans, copyPrefix]);
  return { pinnedNoteIds, pinnedPlanIds, togglePin, copyPin: Boolean(copyPrefix) };
};

const visiblePinIds = (ids: string[], prefix: string) => new Set(ids.filter((id) => id.startsWith(prefix)).map((id) => id.slice(prefix.length)));
