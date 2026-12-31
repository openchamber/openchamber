import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { machineRequestErrorText } from '@/components/sections/machines/machine-error';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Radio } from '@/components/ui/radio';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Spinner } from '@/components/ui/spinner';
import { useSessionMovePlan } from '@/hooks/useSessionMovePlan';
import { useI18n } from '@/lib/i18n';
import { useNodeMark } from '@/lib/locations/nodes-store';
import { moveSessionToMachine, type MoveDestination } from '@/lib/locations/machine-work-api';
import { MachineRequestError } from '@/lib/locations/nodes-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { useSessionUIStore } from '@/sync/session-ui-store';

const CHOICE_ROW = 'flex min-w-0 items-center gap-2 py-1';

export function MoveSessionToMachineDialog({ sessionId, title, machineId, source, onClose }: { sessionId: string; title: string; machineId: string; source: string | null; onClose: () => void }) {
  const { t } = useI18n();
  const node = useNodeMark(machineId);
  const machine = machineId === 'local' ? t('settings.machines.thisComputer') : node?.name;
  const { plan, checkout, selectCheckout, destination, selectDestination, push, setPush, error, setError } = useSessionMovePlan(machineId, sessionId, source);
  const [busy, setBusy] = React.useState(false);

  const selectedCheckout = plan?.checkouts.find((entry) => entry.directory === checkout) ?? null;
  const holder = selectedCheckout?.holder ?? null;
  const branchDiverged = selectedCheckout?.branchDiverged === true;
  const branchClash = selectedCheckout?.branchClash === true;
  const [revealedForCheckout, setRevealedForCheckout] = React.useState<string | null>(null);
  const showDestinationChoice = Boolean(plan?.worktreeSupported && selectedCheckout && (holder !== null || branchDiverged || branchClash || revealedForCheckout === checkout));
  const existingDisabled = Boolean(holder?.diverged || branchDiverged || branchClash || (holder?.dirty && !holder.headMatchesCommit));
  const effectiveDestination: MoveDestination = showDestinationChoice ? destination : 'existing';

  const blocked = !plan || !checkout || (plan.needsPush && (!plan.canPush || !push)) || (effectiveDestination === 'existing' && existingDisabled);

  const move = async () => {
    if (!machine || !checkout || blocked || busy) return;
    const isCurrentRuntime = captureRuntimeInstance();
    setBusy(true);
    setError(null);
    try {
      const body = effectiveDestination === 'worktree'
        ? { projectDirectory: checkout, push, destination: effectiveDestination }
        : { projectDirectory: checkout, push };
      const result = await moveSessionToMachine(machineId, sessionId, source, body);
      if (isCurrentRuntime()) {
        onClose();
        await useSessionUIStore.getState().setCurrentSession(result.sessionId, result.key, { confirmedDirectory: true });
      }
    } catch (failure) {
      if (isCurrentRuntime()) {
        if (plan?.worktreeSupported && failure instanceof MachineRequestError && ['checkout_dirty', 'branch_diverged', 'branch_name_conflict'].includes(failure.code ?? '')) {
          setRevealedForCheckout(checkout);
        }
        setError(failure);
      }
    } finally {
      setBusy(false);
    }
  };

  const destinationNotice = !showDestinationChoice || !plan || !machine ? null
    : holder?.dirty ? t('machineWork.move.holderDirty', { branch: plan.branch ?? '', directory: holder.directory })
      : holder?.diverged ? t('machineWork.move.holderDiverged', { branch: plan.branch ?? '', directory: holder.directory })
        : branchDiverged ? t('machineWork.move.branchDiverged', { branch: plan.branch ?? '', machine })
          : branchClash ? t('machineWork.move.branchClash', { branch: plan.branch ?? '', machine })
            : null;

  const failureText = error instanceof MachineRequestError && error.code === 'insecure_route'
    ? t('machineWork.move.insecureRoute')
    : error ? machineRequestErrorText(t, error, 'machineWork.failed').text : null;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{machine ? t('machineWork.move.titleTo', { machine }) : t('machineWork.move.title')}</DialogTitle>
          <DialogDescription dir="auto" className="truncate">{title}</DialogDescription>
        </DialogHeader>
        {!plan || !machine ? (
          <div className="flex min-h-24 items-center justify-center">{!error && <Spinner aria-label={t('machineWork.loading')} />}</div>
        ) : (
          <div className="space-y-3">
            {plan.checkouts.length === 0 ? (
              <p className="typography-meta text-[var(--status-warning-text)]">{t('machineWork.move.noCheckout', { machine, repository: plan.identity })}</p>
            ) : plan.checkouts.length > 1 ? (
              <section className="space-y-1">
                <h3 className="typography-meta text-muted-foreground">{t('machineWork.move.checkout')}</h3>
                {plan.checkouts.map((entry) => (
                  <label key={entry.directory} className={CHOICE_ROW}>
                    <Radio checked={checkout === entry.directory} onChange={() => selectCheckout(entry.directory)} disabled={busy} ariaLabel={entry.directory} />
                    <span className="min-w-0 truncate typography-ui-label" dir="ltr" title={entry.directory}>{entry.directory}</span>
                  </label>
                ))}
              </section>
            ) : null}
            {showDestinationChoice && (
              <section className="space-y-1">
                <h3 className="typography-meta text-muted-foreground">{t('machineWork.move.destination')}</h3>
                <label className={CHOICE_ROW}>
                  <Radio
                    checked={destination === 'existing'}
                    onChange={() => selectDestination('existing')}
                    disabled={busy || existingDisabled}
                    ariaLabel={t('machineWork.move.destinationExisting')}
                  />
                  <span
                    className={existingDisabled ? 'min-w-0 truncate typography-ui-label text-muted-foreground' : 'min-w-0 truncate typography-ui-label'}
                    title={holder?.directory ?? checkout ?? undefined}
                  >
                    {t('machineWork.move.destinationExisting')}
                  </span>
                </label>
                <label className={CHOICE_ROW}>
                  <Radio
                    checked={destination === 'worktree'}
                    onChange={() => selectDestination('worktree')}
                    disabled={busy}
                    ariaLabel={t('machineWork.move.destinationWorktree')}
                  />
                  <span className="min-w-0 truncate typography-ui-label">{t('machineWork.move.destinationWorktree')}</span>
                </label>
                <p className="typography-meta text-muted-foreground">{t('machineWork.move.destinationWorktreeHint')}</p>
                {destinationNotice && (
                  <p className="wrap-anywhere typography-meta text-[var(--status-warning-text)]" dir="auto">{destinationNotice}</p>
                )}
              </section>
            )}
            <ul className="space-y-1.5 typography-meta text-muted-foreground">
              <li className="flex items-center gap-2">
                <Icon name="git-branch" className="size-4 shrink-0" />
                <span className="min-w-0 truncate" dir="ltr">{plan.branch ?? plan.commit.slice(0, 8)}</span>
              </li>
              {plan.uncommitted && <li>{t('machineWork.move.uncommitted')}</li>}
            </ul>
            {plan.newFiles.length > 0 && (
              <section className="space-y-1">
                <h3 className="typography-meta text-muted-foreground">{t('machineWork.move.newFiles', { machine })}</h3>
                <ScrollableOverlay outerClassName="max-h-32" className="flex flex-col" disableHorizontal>
                  {plan.newFiles.map((file) => (
                    <span key={file} className="min-w-0 truncate py-0.5 typography-ui-label" dir="ltr" title={file}>{file}</span>
                  ))}
                </ScrollableOverlay>
              </section>
            )}
            {plan.needsPush && plan.canPush && (
              <label className={CHOICE_ROW}>
                <Checkbox checked={push} onChange={setPush} disabled={busy} ariaLabel={t('machineWork.move.push', { branch: plan.branch ?? '' })} />
                <span className="typography-ui-label">{t('machineWork.move.push', { branch: plan.branch ?? '' })}</span>
              </label>
            )}
            {plan.needsPush && !plan.canPush && <p className="typography-meta text-[var(--status-warning-text)]">{t('machineWork.move.detached')}</p>}
          </div>
        )}
        <div role="status" className="min-h-lh typography-meta text-destructive">
          {failureText && <p dir="auto">{failureText}</p>}
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            {t('machineWork.close')}
          </Button>
          {machine && (
            <Button onClick={() => void move()} disabled={busy || blocked} aria-busy={busy || undefined}>
              <ButtonFeedback state={busy ? 'pending' : null}>{t('machineWork.move.submit')}</ButtonFeedback>
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
