import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { BusyDots } from '@/components/ui/busy-dots';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import type { WorkflowRun, WorkflowRunDetail } from '@/lib/workflows/model';
import { readResult } from '@/lib/workflows/resultModel';
import { useCopyConfirmation } from '../useCopyConfirmation';
import { WorkflowStructuredResult } from './WorkflowStructuredResult';

const Note: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="px-4 py-6 typography-meta text-muted-foreground">{children}</p>;

export const CopyValueButton: React.FC<{ value: string; label: string; copiedLabel?: string; size?: 'xs' | 'sm' }> = ({ value, label, copiedLabel, size = 'sm' }) => {
  const { t } = useI18n();
  const done = copiedLabel ?? t('workflows.panel.copied');
  const confirmation = useCopyConfirmation();
  const copied = confirmation.copied === value;
  const copy = async () => {
    const result = await copyTextToClipboard(value);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    confirmation.confirm(value);
  };
  return (
    <span className="inline-flex shrink-0">
      <ButtonTooltip label={copied ? done : label}>
        <Button type="button" size={size} variant="ghost" onClick={() => void copy()} aria-label={label}>
          <Icon name={copied ? 'check' : 'file-copy'} className="size-3.5" />
        </Button>
      </ButtonTooltip>
      <span role="status" className="sr-only">{copied ? done : null}</span>
    </span>
  );
};

export const WorkflowResultView: React.FC<{ run: WorkflowRun; detail: WorkflowRunDetail | null; failed: boolean; narrow: boolean }> = ({ run, detail, failed, narrow }) => {
  const { t } = useI18n();
  const result = detail?.result;
  const node = React.useMemo(() => (result?.kind === 'json' ? readResult(result.tree) : null), [result]);
  const errorBox = run.error && (run.state === 'failed' || run.state === 'stopped') ? (
    <Banner tone={run.state === 'failed' ? 'error' : 'neutral'} className="mx-3 mt-3"><span dir="auto">{run.error}</span></Banner>
  ) : null;

  if (run.state === 'awaiting-approval' || run.state === 'running' || run.state === 'waiting') return <Note>{t('workflows.panel.result.pending')}</Note>;
  if (run.state === 'declined') return <Note>{t('workflows.panel.result.declined')}</Note>;
  if (failed && !detail) return <>{errorBox}<Note>{t('workflows.panel.detail.loadFailed')}</Note></>;
  if (!detail) return <>{errorBox}<Note>{t('workflows.panel.agent.loading')}<BusyDots /></Note></>;
  if (!result || (result.kind === 'json' && result.value === null)) return <>{errorBox}{errorBox ? null : <Note>{t('workflows.panel.result.none')}</Note>}</>;

  return (
    <div className="flex flex-col">
      {errorBox}
      <div className="flex flex-col gap-2 px-3 py-3 sm:px-4">
        {node
          ? <WorkflowStructuredResult node={node} narrow={narrow} />
          : <WorkflowStructuredResult node={{ kind: 'text', text: result.kind === 'text' ? result.text : '' }} narrow={narrow} />}
      </div>
    </div>
  );
};
