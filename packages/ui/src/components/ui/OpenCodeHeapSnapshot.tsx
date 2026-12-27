import React from 'react';
import { toast } from '@/components/ui';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useTransientFlag } from '@/hooks/useTransientFlag';
import { copyTextToClipboard } from '@/lib/clipboard';
import { isDesktopLocalOriginActive, revealDesktopPath } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { opencodeClient } from '@/lib/opencode/client';

type SnapshotState =
  | { kind: 'idle' }
  | { kind: 'writing' }
  | { kind: 'written'; path: string }
  | { kind: 'failed' };

export const OpenCodeHeapSnapshot: React.FC = () => {
  const { t } = useI18n();
  const [state, setState] = React.useState<SnapshotState>({ kind: 'idle' });

  const [pathCopied, confirmPathCopied] = useTransientFlag();

  const handleWrite = React.useCallback(async () => {
    setState({ kind: 'writing' });
    try {
      const { path } = await opencodeClient.writeHeapSnapshot();
      setState({ kind: 'written', path });
    } catch {
      setState({ kind: 'failed' });
    }
  }, []);

  const handleReveal = React.useCallback(async (path: string) => {
    if (!(await revealDesktopPath(path))) toast.error(t('openCodeStatusDialog.heapSnapshot.revealFailed'));
  }, [t]);

  const handleCopyPath = React.useCallback(async (path: string) => {
    const result = await copyTextToClipboard(path);
    if (result.ok) confirmPathCopied();
    else toast.error(t('openCodeStatusDialog.heapSnapshot.copyFailed'));
  }, [confirmPathCopied, t]);

  const status = (() => {
    switch (state.kind) {
      case 'idle': return t('openCodeStatusDialog.heapSnapshot.hint');
      case 'writing': return t('openCodeStatusDialog.heapSnapshot.writing');
      case 'written': return t('openCodeStatusDialog.heapSnapshot.written', { path: state.path });
      case 'failed': return t('openCodeStatusDialog.heapSnapshot.failed');
    }
  })();

  return (
    <div className="flex items-center gap-2">
      <p
        className={state.kind === 'failed' ? 'min-w-0 flex-1 truncate typography-meta text-[var(--error-text)]' : 'min-w-0 flex-1 truncate typography-meta text-muted-foreground'}
        title={status}
      >
        {status}
      </p>
      {state.kind === 'written' && (
        isDesktopLocalOriginActive() ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => void handleReveal(state.path)}>
            {t('openCodeStatusDialog.heapSnapshot.reveal')}
          </Button>
        ) : (
          <Button type="button" variant="ghost" size="sm" onClick={() => void handleCopyPath(state.path)}>
            <ButtonFeedback state={pathCopied ? 'success' : null}>{t('openCodeStatusDialog.heapSnapshot.copyPath')}</ButtonFeedback>
          </Button>
        )
      )}
      <Button type="button" variant="outline" size="sm" onClick={() => void handleWrite()} disabled={state.kind === 'writing'} aria-busy={state.kind === 'writing'}>
        <ButtonFeedback state={state.kind === 'writing' ? 'pending' : null}>{t('openCodeStatusDialog.heapSnapshot.action')}</ButtonFeedback>
      </Button>
      <span role="status" className="sr-only">{pathCopied ? t('openCodeStatusDialog.heapSnapshot.pathCopied') : null}</span>
    </div>
  );
};
