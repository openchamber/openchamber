import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { useIsSessionAiRenamePending, useSessionAiRename } from '@/sync/use-session-ai-rename';
import { useTitleModelAvailability } from '@/hooks/useSmallModelAvailability';
import type { SessionModelRef } from '@/stores/useSmallModelStore';

export function useSessionAiRenameAction(sessionID: string, directory: string | null | undefined, open: boolean) {
  const { t } = useI18n();
  const { prepare, rename } = useSessionAiRename(sessionID, directory);
  const pending = useIsSessionAiRenamePending(sessionID, directory);
  const [availability, setAvailability] = useState<'checking' | 'ready' | 'empty' | 'error'>('checking');
  const unsupported = isVSCodeRuntime();
  const [sessionModel, setSessionModel] = useState<SessionModelRef | null>(null);
  const noSmallModel = useTitleModelAvailability(directory, open ? sessionModel : null) === 'unavailable';

  useEffect(() => {
    if (!open || !directory || unsupported || pending) return;
    const controller = new AbortController();
    const unsubscribe = subscribeRuntimeEndpointWillChange(() => controller.abort());
    setAvailability('checking');
    void prepare(controller.signal).then(({ turns }) => {
      if (controller.signal.aborted) return;
      const last = turns.at(-1)?.assistant.info;
      setSessionModel(last ? { providerID: last.providerID, modelID: last.modelID } : null);
      setAvailability(last ? 'ready' : 'empty');
    }).catch(() => {
      if (!controller.signal.aborted) setAvailability('error');
    });
    return () => { controller.abort(); unsubscribe(); };
  }, [directory, open, pending, prepare, unsupported]);

  const disabled = unsupported || !directory || pending || noSmallModel || availability === 'checking' || availability === 'empty';
  const hint = unsupported ? t('sessions.aiRename.unsupported')
    : pending ? t('sessions.aiRename.generating')
      : noSmallModel ? t('sessions.aiRename.noSmallModel')
        : availability === 'checking' ? t('sessions.aiRename.checking')
          : availability === 'empty' ? t('sessions.aiRename.noCompletedTurns')
            : t('sessions.sidebar.session.menuHint.aiRename');
  const run = useCallback(() => {
    void rename().catch(() => toast.error(t('sessions.aiRename.failed')));
  }, [rename, t]);

  return { pending, disabled, hint, run };
}
