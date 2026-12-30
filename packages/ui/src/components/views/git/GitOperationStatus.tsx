import type { ReactNode } from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { GitActionRecovery } from './useGitOperationRecovery';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';

function StatusNote({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-foreground">
      <span className="flex h-[1lh] shrink-0 items-center"><Icon name="alert" className="size-3.5 text-[var(--status-warning)]" /></span>
      <span className="min-w-0">{children}</span>
    </p>
  );
}

export function GitOperationStatus({ entry, onRefresh, onCancel, className }: {
  entry: GitActionRecovery | undefined;
  onRefresh: () => void;
  onCancel: () => void;
  className?: string;
}) {
  const { t } = useI18n();
  if (!entry) return null;
  const restored = entry.pending ?? [];
  const runningReads = entry.executing ? [] : entry.reads.filter(({ operation, availability }) => availability === 'available'
    && operation.state === 'running');
  const settledReads = entry.reads.filter(({ operation, availability }) => availability === 'unavailable'
    || (operation.state !== 'planned' && operation.state !== 'running' && operation.state !== 'succeeded'));
  const problem = entry.problem === 'reconciling' && !restored.length ? null : entry.problem;
  const unreadRestored = restored.filter((reference) => !entry.reads.some((read) => read.operation.operationId === reference.operationId));
  if (!runningReads.length && !settledReads.length && !unreadRestored.length && !problem) return null;
  const last = entry.reads.at(-1);
  const canCancel = last?.availability === 'unavailable' && (last.operation.state === 'planned' || last.operation.state === 'running');
  const unknown = Boolean(unreadRestored.length || settledReads.some(({ operation, availability }) => availability === 'unavailable'
    || operation.state === 'outcome-unknown'));
  return (
    <section
      className={cn('min-w-0 shrink-0 rounded-lg oc-tile p-3 typography-meta', className)}
      aria-live="polite"
      aria-busy={entry.checking}
      aria-label={t('gitView.operation.title')}
    >
      <ScrollableOverlay outerClassName="max-h-48" className="space-y-1" disableHorizontal>
        {problem ? <StatusNote>{t(`gitView.operation.recovery.${problem}`)}</StatusNote> : null}
        {runningReads.map(({ operation }) => (
          <p key={operation.operationId} className="text-foreground">{t(`gitView.operation.state.${operation.state}`)}</p>
        ))}
        {unreadRestored.map((reference) => (
          <div key={reference.operationId} className="space-y-1 text-muted-foreground">
            <p>{t('gitView.operation.state.unavailable')}</p>
            <code className="block break-all typography-micro">{reference.operationId}</code>
          </div>
        ))}
        {settledReads.map(({ operation, availability }) => {
          const unavailable = availability === 'unavailable' || operation.state === 'outcome-unknown';
          const hydrationProblems = operation.hydration
            ? [...operation.hydration.submodules.map((item) => ({ ...item, kind: 'submodule' as const })),
              ...operation.hydration.lfs.map((item) => ({ ...item, kind: 'lfs' as const }))]
              .filter((item) => item.status !== 'succeeded' && item.status !== 'not-needed')
            : [];
          return (
            <div key={operation.operationId} className="space-y-1">
              <p className="text-foreground">
                {t(`gitView.operation.state.${availability === 'unavailable' ? 'unavailable' : operation.state}`)}
              </p>
              {'error' in operation ? <p className="break-words text-muted-foreground">{operation.error.message}</p> : null}
              {operation.stepResults?.map((step) => <p key={step.step} className="flex justify-between gap-3 text-muted-foreground">
                <span>{t(`gitView.sync.${step.step}`)}</span>
                <span>{t(`gitView.operation.state.${step.status}`)}</span>
              </p>)}
              {hydrationProblems.map((item) => (
                <p key={`${item.kind}:${item.path}:${item.endpoint?.fingerprint ?? item.status}`} className="break-words text-muted-foreground">
                  {item.path} · {t(item.kind === 'submodule' ? 'gitView.hydration.kind.submodule' : 'gitView.hydration.kind.lfs')}
                  {' · '}{t(`gitView.hydration.status.${item.status}`)}
                  {item.endpoint ? <> · <code>{item.endpoint.displayUrl}</code></> : null}
                  {item.error ? ` · ${item.error.message}` : null}
                </p>
              ))}
              {unavailable ? <code className="block break-all typography-micro text-muted-foreground">{operation.operationId}</code> : null}
            </div>
          );
        })}
        {unknown ? <StatusNote>{t('gitView.operation.unknownHint')}</StatusNote> : null}
        {unknown ? <p className="text-muted-foreground">{t('gitView.operation.recovery.inspect')}</p> : null}
      </ScrollableOverlay>
      {unknown || problem || runningReads.length ? <div className="mt-3 flex flex-wrap gap-2">
        <ButtonTooltip sideOffset={8} label={t('contextTooltips.git.checkOperation')}>
          <Button variant="outline" size="sm" disabled={entry.checking} aria-busy={entry.checking} onClick={onRefresh}>
            <ButtonFeedback state={entry.checking ? 'pending' : null}>{t('gitView.operation.refresh')}</ButtonFeedback>
          </Button>
        </ButtonTooltip>
        {canCancel ? <Button variant="ghost" size="sm" disabled={entry.checking} onClick={onCancel}>{t('gitView.operation.cancel')}</Button> : null}
      </div> : null}
    </section>
  );
}
