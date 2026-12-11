import { toast } from '@/components/ui';
import type { I18nKey } from '@/lib/i18n';
import { PROJECT_NOTE_BODY_MAX_LENGTH, type ProjectRef } from '@/lib/projectContextApi';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { summarizeSelectionForNotes } from '@/lib/smallModel';
import { useProjectContextStore } from '@/stores/useProjectContextStore';

const normalizeDistilledInsight = (insight: string): string => (
  insight.trim().replace(/^[-*+]\s+/, '').slice(0, PROJECT_NOTE_BODY_MAX_LENGTH)
);

export const addSelectionToNotes = async (
  text: string,
  sessionId: string | null,
  project: ProjectRef,
  t: (key: I18nKey) => string,
): Promise<boolean> => {
  const isCurrentVisit = captureRuntimeInstance();
  try {
    const insight = normalizeDistilledInsight(await summarizeSelectionForNotes(text, sessionId));
    if (!isCurrentVisit()) return false;
    const saved = await useProjectContextStore.getState().createNote(project, {
      body: insight,
      source: 'selection',
      ...(sessionId ? { origin: { sessionId } } : {}),
    }, isCurrentVisit);
    if (!isCurrentVisit()) return false;
    if (!saved) {
      toast.error(t('chat.textSelection.toast.addToNotesFailed'));
      return false;
    }
    toast.success(t('chat.textSelection.toast.addToNotesSuccess'));
    return true;
  } catch (error) {
    if (!isCurrentVisit()) return false;
    const description = error instanceof Error ? error.message : undefined;
    toast.error(t('chat.textSelection.toast.addToNotesFailed'), description ? { description } : undefined);
    return false;
  }
};
