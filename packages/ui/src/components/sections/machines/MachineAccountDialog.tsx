import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Spinner } from '@/components/ui/spinner';
import { useMachineAccountJob } from '@/hooks/useMachineAccountJob';
import { groupedMatch } from '@/lib/account/groupedMatch';
import { kindLabel } from '@/lib/account/syncKinds';
import { useI18n } from '@/lib/i18n';
import { cancelMachineAccountJob } from '@/lib/locations/machine-work-api';
import type { Machine } from '@/lib/locations/nodes-api';
import { openExternalUrl } from '@/lib/url';
import { cn } from '@/lib/utils';
import { machineErrorText, machineRequestErrorText } from './machine-error';

const LOGIN_NAMES = new Map([
  ['github', 'GitHub'], ['gitlab', 'GitLab'], ['gitea', 'Gitea'], ['forgejo', 'Forgejo'], ['linear', 'Linear'],
  ['chatgpt', 'ChatGPT'], ['openai', 'OpenAI'], ['xai', 'xAI'], ['opencode', 'OpenCode'], ['claude-code', 'Claude'],
]);

type StepState = 'waiting' | 'active' | 'done' | 'failed';

function Step({ state, title, children }: { state: StepState; title: string; children?: React.ReactNode }) {
  return (
    <li className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="flex size-4 shrink-0 items-center justify-center">
          {state === 'active' && <Spinner aria-hidden className="size-4" />}
          {state === 'done' && <Icon name="check" className="size-4 text-[var(--status-success-text)]" />}
          {state === 'failed' && <Icon name="error-warning" className="size-4 text-[var(--status-error-text)]" />}
          {state === 'waiting' && <span className="size-1.5 rounded-full bg-muted-foreground" />}
        </span>
        <span className={cn('typography-ui-label', state === 'waiting' && 'text-muted-foreground')}>{title}</span>
      </div>
      {children && <div className="space-y-2 ps-6 typography-meta text-muted-foreground">{children}</div>}
    </li>
  );
}

interface MachineAccountDialogProps {
  machine: Pick<Machine, 'id' | 'name'>;
  autoStart: boolean;
  onClose: () => void;
}

export function MachineAccountDialog({ machine, autoStart, onClose }: MachineAccountDialogProps) {
  const { t } = useI18n();
  const { job, requestError, starting, running, start, confirmMatch } = useMachineAccountJob(machine.id, autoStart);

  const cancel = async () => {
    if (running) await cancelMachineAccountJob(machine.id).catch(() => undefined);
    onClose();
  };

  const failed = job?.state === 'failed' ? job.error : null;
  const signInState: StepState = !job ? 'waiting' : job.account ? 'done' : failed ? 'failed' : 'active';
  const keysState: StepState = !job?.account ? 'waiting' : job.keysReady ? 'done' : failed ? 'failed' : 'active';
  const syncState: StepState = !job?.keysReady ? 'waiting' : job.synced || (job.state === 'done' && job.syncOff) ? 'done' : failed ? 'failed' : 'active';
  const failureText = requestError ? machineRequestErrorText(t, requestError, 'settings.machines.requestFailed') : null;
  const signInUrl = job?.signIn ? job.signIn.verificationUriComplete ?? job.signIn.verificationUri : null;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('machineWork.account.title', { name: machine.name })}</DialogTitle>
          <DialogDescription>{t('machineWork.account.description')}</DialogDescription>
        </DialogHeader>
        {job ? (
          <ol className="space-y-3">
            <Step state={signInState} title={job.account ? t('machineWork.account.signedIn', { email: job.account.email }) : t('machineWork.account.signIn')}>
              {running && job.awaitingConsent && <p>{t('machineWork.account.confirmThere', { name: machine.name })}</p>}
              {job.signIn && !job.account && (
                <>
                  <p>{t('machineWork.account.signInHint')}</p>
                  <div className="flex items-center gap-3">
                    <code className="rounded bg-[var(--surface-elevated)] px-2 py-1 font-mono typography-ui-label text-foreground">{job.signIn.userCode}</code>
                    {signInUrl && (
                      <Button size="sm" variant="outline" onClick={() => void openExternalUrl(signInUrl)}>
                        <Icon name="external-link" className="size-4" />
                        {t('machineWork.account.openApproval')}
                      </Button>
                    )}
                  </div>
                </>
              )}
            </Step>
            <Step state={keysState} title={job.keysReady ? t('machineWork.account.keysReady') : t('machineWork.account.keys')}>
              {job.account && !job.keysReady && job.storageNotSetUp && <p>{t('machineWork.account.storageNotSetUp')}</p>}
              {job.account && !job.keysReady && job.enrolment?.match && job.awaitingMatch && (
                <>
                  <p>{t('machineWork.account.matchPick', { code: groupedMatch(job.enrolment.match) })}</p>
                  <Button size="sm" variant="outline" onClick={() => void confirmMatch()}>{t('machineWork.account.matchSeen')}</Button>
                </>
              )}
              {job.account && !job.keysReady && job.enrolment && !job.enrolment.match && !job.invited && (
                <>
                  <p>{t('machineWork.account.keysApprove')}</p>
                  <code className="inline-block rounded bg-[var(--surface-elevated)] px-2 py-1 font-mono typography-ui-label text-foreground">{job.enrolment.code}</code>
                </>
              )}
              {job.account && !job.keysReady && job.enrolment && job.invited && <p>{t('machineWork.account.keysFromHere')}</p>}
            </Step>
            <Step
              state={syncState}
              title={job.synced && job.synced.kinds > 0
                ? t('machineWork.account.synced')
                : job.synced ? t('machineWork.account.syncOff')
                : job.state === 'done' && job.syncOff ? t('machineWork.account.syncOff') : t('machineWork.account.sync')}
            >
              {job.syncing && job.syncing.length > 0 && <p dir="auto" className="truncate" title={job.syncing.map((kind) => kindLabel(t, kind)).join(', ')}>{job.syncing.map((kind) => kindLabel(t, kind)).join(', ')}</p>}
              {job.synced && job.synced.held > 0 && <p>{t('machineWork.account.held', { count: job.synced.held })}</p>}
            </Step>
            {job.state === 'done' && job.logins.length > 0 && (
              <Step state="waiting" title={t('machineWork.account.signInHereToo')}>
                <p>{t('machineWork.account.signInHereTooHint')}</p>
                <ul className="space-y-0.5">
                  {job.logins.map((login) => (
                    <li key={`${login.provider}:${login.account}`} className="truncate text-foreground" title={login.label}>
                      {LOGIN_NAMES.get(login.provider) ?? login.provider} · <bdi>{login.label}</bdi>
                    </li>
                  ))}
                </ul>
              </Step>
            )}
          </ol>
        ) : null}
        <div role="status" className="min-h-lh typography-meta text-destructive">
          {failed && <p dir="auto">{machineErrorText(t, failed.code, failed.message).text}</p>}
          {failureText && <p dir="auto">{failureText.text}</p>}
        </div>
        <DialogFooter>
          {job?.state === 'done' ? (
            <Button onClick={onClose}>{t('machineWork.done')}</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => void cancel()}>{running ? t('settings.machines.cancel') : t('machineWork.close')}</Button>
              {!running && (
                <Button onClick={() => void start()} disabled={starting} aria-busy={starting}>
                  <ButtonFeedback state={starting ? 'pending' : null}>{job ? t('machineWork.account.retry') : t('machineWork.account.start')}</ButtonFeedback>
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
