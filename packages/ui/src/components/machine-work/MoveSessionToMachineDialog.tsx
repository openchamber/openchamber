import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { machineRequestErrorText } from '@/components/sections/machines/machine-error';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Radio } from '@/components/ui/radio';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Spinner } from '@/components/ui/spinner';
import { useSessionMovePlan } from '@/hooks/useSessionMovePlan';
import { useI18n } from '@/lib/i18n';
import type { NodeMark } from '@/lib/locations/nodes-store';
import { moveSessionToMachine } from '@/lib/locations/machine-work-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { MachinePicker } from './MachinePicker';

const CHOICE_ROW = 'flex min-w-0 items-center gap-2 py-1';

export function MoveSessionToMachineDialog({ sessionId, title, onClose }: { sessionId: string; title: string; onClose: () => void }) {
  const { t } = useI18n();
  const [machine, setMachine] = React.useState<NodeMark | null>(null);
  const { plan, checkout, setCheckout, push, setPush, error, setError } = useSessionMovePlan(machine?.id ?? null, sessionId);
  const [busy, setBusy] = React.useState(false);
  const [moved, setMoved] = React.useState<{ sessionId: string; key: string } | null>(null);

  const newFilesHeldBack = plan !== null && plan.newFiles.length > 0 && !plan.routeIsSecure;
  const blocked = !plan || !checkout || newFilesHeldBack || (plan.needsPush && (!plan.canPush || !push));

  const move = async () => {
    if (!machine || !checkout || blocked || busy) return;
    const isCurrentRuntime = captureRuntimeInstance();
    setBusy(true);
    setError(null);
    try {
      const result = await moveSessionToMachine(machine.id, sessionId, { projectDirectory: checkout, push });
      if (isCurrentRuntime()) setMoved({ sessionId: result.sessionId, key: result.key });
    } catch (failure) {
      if (isCurrentRuntime()) setError(failure);
    } finally {
      setBusy(false);
    }
  };

  const openMoved = () => {
    if (!moved) return;
    onClose();
    useSessionUIStore.getState().setCurrentSession(moved.sessionId, moved.key);
  };

  const failureText = error ? machineRequestErrorText(t, error, 'machineWork.failed') : null;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{machine ? t('machineWork.move.titleTo', { machine: machine.name }) : t('machineWork.move.title')}</DialogTitle>
          <DialogDescription dir="auto" className="truncate">{title}</DialogDescription>
        </DialogHeader>
        {moved && machine ? (
          <div className="flex items-start gap-2">
            <Icon name="check" className="mt-0.5 size-4 shrink-0 text-[var(--status-success-text)]" />
            <p className="typography-ui-label">{t('machineWork.move.done', { machine: machine.name })}</p>
          </div>
        ) : !machine ? (
          <MachinePicker onPick={setMachine} />
        ) : !plan ? (
          <div className="flex min-h-24 items-center justify-center">{!error && <Spinner aria-label={t('machineWork.loading')} />}</div>
        ) : (
          <div className="space-y-3">
            {plan.checkouts.length === 0 ? (
              <p className="typography-meta text-[var(--status-warning-text)]">{t('machineWork.move.noCheckout', { machine: machine.name, repository: plan.identity })}</p>
            ) : plan.checkouts.length > 1 ? (
              <section className="space-y-1">
                <h3 className="typography-meta text-muted-foreground">{t('machineWork.move.checkout')}</h3>
                {plan.checkouts.map((entry) => (
                  <label key={entry.directory} className={CHOICE_ROW}>
                    <Radio checked={checkout === entry.directory} onChange={() => setCheckout(entry.directory)} disabled={busy} />
                    <span className="min-w-0 truncate typography-ui-label" dir="ltr" title={entry.directory}>{entry.directory}</span>
                  </label>
                ))}
              </section>
            ) : null}
            <ul className="space-y-1.5 typography-meta text-muted-foreground">
              <li className="flex items-center gap-2">
                <Icon name="git-branch" className="size-4 shrink-0" />
                <span className="min-w-0 truncate" dir="ltr">{plan.branch ?? plan.commit.slice(0, 8)}</span>
              </li>
              {plan.uncommitted && <li>{t('machineWork.move.uncommitted')}</li>}
              <li>{t('machineWork.move.pointer')}</li>
            </ul>
            {plan.newFiles.length > 0 && (
              <section className="space-y-1">
                <h3 className="typography-meta text-muted-foreground">{t('machineWork.move.newFiles', { machine: machine.name })}</h3>
                <ScrollableOverlay outerClassName="max-h-32" className="flex flex-col" disableHorizontal>
                  {plan.newFiles.map((file) => (
                    <span key={file} className="min-w-0 truncate py-0.5 typography-ui-label" dir="ltr" title={file}>{file}</span>
                  ))}
                </ScrollableOverlay>
                {newFilesHeldBack && <p className="typography-meta text-[var(--status-warning-text)]">{t('machineWork.move.insecureRoute')}</p>}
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
          {failureText && <p dir="auto">{failureText.text}</p>}
        </div>
        <DialogFooter>
          {moved ? (
            <>
              <Button variant="outline" onClick={onClose}>{t('machineWork.close')}</Button>
              <Button onClick={openMoved}>{t('machineWork.move.open')}</Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={() => (machine ? setMachine(null) : onClose())}>
                {machine ? t('machineWork.back') : t('machineWork.close')}
              </Button>
              {machine && (
                <Button onClick={() => void move()} disabled={busy || blocked}>
                  {busy ? <Spinner aria-hidden /> : null}
                  {t('machineWork.move.submit')}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
