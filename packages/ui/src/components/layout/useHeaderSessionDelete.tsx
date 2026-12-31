import React from 'react';
import { toast } from '@/components/ui';
import { resolveSessionSubtreeIds, runSessionSubtreeAction } from '@/components/session/sidebar/sessions/sessionSubtreeActions';
import { SessionDeleteConfirmDialog } from '@/components/session/sidebar/shell/ConfirmDialogs';
import { useI18n } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

type PendingDelete = { session: Session; descendantIds: string[]; askedIn: string | null };

export const useHeaderSessionDelete = (currentSessionId: string | null) => {
  const { t } = useI18n();
  const [pending, setPending] = React.useState<PendingDelete | null>(null);
  if (pending && pending.askedIn !== currentSessionId) setPending(null);

  const requestDelete = React.useCallback(async (sessionId: string): Promise<void> => {
    const session = useGlobalSessionsStore.getState().entityById.get(sessionId);
    if (!session) return;
    const descendantIds = await resolveSessionSubtreeIds(sessionId, [], true);
    if (!descendantIds) {
      toast.error(t('sessions.sidebar.session.delete.error'));
      return;
    }
    setPending({ session, descendantIds, askedIn: currentSessionId });
  }, [currentSessionId, t]);

  const dialog = pending ? (
    <SessionDeleteConfirmDialog
      value={{ session: pending.session, descendantIds: pending.descendantIds, archivedBucket: true }}
      setValue={() => setPending(null)}
      onConfirm={async () => {
        setPending(null);
        await runSessionSubtreeAction('delete', pending.session, pending.descendantIds, useSessionUIStore.getState(), t);
      }}
    />
  ) : null;

  return { requestDelete, dialog };
};
