import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { machineRequestErrorText } from '@/components/sections/machines/machine-error';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Radio } from '@/components/ui/radio';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Spinner } from '@/components/ui/spinner';
import { useMachines } from '@/hooks/useMachines';
import { useSendProjectChoices } from '@/hooks/useSendProjectChoices';
import { useI18n } from '@/lib/i18n';
import type { NodeMark } from '@/lib/locations/nodes-store';
import { sendProjectToMachine } from '@/lib/locations/machine-work-api';
import { normalizePath } from '@/lib/pathNormalization';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useUIStore } from '@/stores/useUIStore';
import { MachinePicker } from './MachinePicker';

type Sent = { key: string; cloned: boolean; written: number };

const CHOICE_ROW = 'flex min-w-0 items-center gap-2 py-1';

const formatSize = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${Math.ceil(bytes / 1024)} KB`);

export function SendProjectDialog({ directory, label, machineId = null, startSession = null, onClose }: {
  directory: string;
  label: string;
  machineId?: string | null;
  startSession?: { projectId: string; draftId: number } | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const machines = useMachines();
  const [chosenId, setChosenId] = React.useState<string | null>(machineId);
  const machine = machines.find((entry) => entry.id === chosenId) ?? null;
  const setMachine = (next: NodeMark | null) => setChosenId(next?.id ?? null);
  const { loaded, target, setTarget, picked, setPicked, error, setError } = useSendProjectChoices(machine?.id ?? null, directory);
  const [busy, setBusy] = React.useState(false);
  const [sent, setSent] = React.useState<Sent | null>(null);
  const projectId = useProjectsStore((state) => state.projects.find((project) => normalizePath(project.path) === normalizePath(directory))?.id ?? null);

  const send = async () => {
    if (!machine || !loaded || busy) return;
    const isCurrentRuntime = captureRuntimeInstance();
    setBusy(true);
    setError(null);
    try {
      const result = await sendProjectToMachine(machine.id, {
        directory,
        files: loaded.routeIsSecure ? Array.from(picked) : [],
        target: target === 'clone' ? { kind: 'clone' } : { kind: 'existing', directory: target },
      });
      if (!isCurrentRuntime()) return;
      if (startSession) {
        const draft = useSessionUIStore.getState().newSessionDraft;
        if (draft?.open && draft.draftId === startSession.draftId && !draft.pendingWorktreeRequestId && !draft.bootstrapPendingDirectory) {
          useSessionUIStore.getState().setNewSessionDraftTarget({ projectId: startSession.projectId, directoryOverride: result.key }, { force: true });
          onClose();
          return;
        }
      }
      setSent(result);
    } catch (failure) {
      if (isCurrentRuntime()) setError(failure);
    } finally {
      setBusy(false);
    }
  };

  const openThere = () => {
    if (!sent) return;
    onClose();
    useUIStore.getState().closeMainSurfaces();
    if (projectId) useProjectsStore.getState().setActiveProjectIdOnly(projectId);
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: projectId, directoryOverride: sent.key });
  };

  const togglePick = (file: string, on: boolean) => setPicked((current) => {
    const next = new Set(current);
    if (on) next.add(file);
    else next.delete(file);
    return next;
  });

  const failureText = error ? machineRequestErrorText(t, error, 'machineWork.failed') : null;

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{machine ? t('machineWork.send.titleTo', { project: label, machine: machine.name }) : t('machineWork.send.title', { project: label })}</DialogTitle>
          <DialogDescription>{startSession && machine ? t('machineWork.send.thenSession', { machine: machine.name }) : t('machineWork.send.description')}</DialogDescription>
        </DialogHeader>
        {sent && machine ? (
          <div className="flex items-start gap-2">
            <Icon name="check" className="mt-0.5 size-4 shrink-0 text-[var(--status-success-text)]" />
            <p className="typography-ui-label">
              {sent.written > 0
                ? t('machineWork.send.readyWithFiles', { machine: machine.name })
                : t('machineWork.send.ready', { machine: machine.name })}
            </p>
          </div>
        ) : !machine ? (
          <MachinePicker onPick={setMachine} />
        ) : !loaded ? (
          <div className="flex min-h-24 items-center justify-center">{!error && <Spinner aria-label={t('machineWork.loading')} />}</div>
        ) : (
          <div className="space-y-4">
            <section className="space-y-1">
              <h3 className="typography-meta text-muted-foreground">{t('machineWork.send.where')}</h3>
              {loaded.checkouts.map((checkout) => (
                <label key={checkout.directory} className={CHOICE_ROW}>
                  <Radio checked={target === checkout.directory} onChange={() => setTarget(checkout.directory)} disabled={busy} />
                  <span className="min-w-0 truncate typography-ui-label" dir="ltr" title={checkout.directory}>{checkout.directory}</span>
                </label>
              ))}
              {loaded.checkouts.length > 0 ? (
                <label className={CHOICE_ROW}>
                  <Radio checked={target === 'clone'} onChange={() => setTarget('clone')} disabled={busy} />
                  <span className="typography-ui-label">{t('machineWork.send.freshClone')}</span>
                </label>
              ) : (
                <p className="typography-meta text-muted-foreground">{t('machineWork.send.cloneHint', { machine: machine.name, repository: loaded.identity })}</p>
              )}
            </section>
            <section className="space-y-1">
              <h3 className="typography-meta text-muted-foreground">{t('machineWork.send.files')}</h3>
              {loaded.files.length === 0 ? (
                <p className="typography-meta text-muted-foreground">{t('machineWork.send.noFiles')}</p>
              ) : (
                <ScrollableOverlay outerClassName="max-h-44" className="flex flex-col" disableHorizontal>
                  {loaded.files.map((file) => (
                    <label key={file.path} className={CHOICE_ROW}>
                      <Checkbox checked={picked.has(file.path)} onChange={(on) => togglePick(file.path, on)} disabled={busy || !loaded.routeIsSecure} ariaLabel={file.path} />
                      <span className="min-w-0 flex-1 truncate typography-ui-label" dir="ltr" title={file.path}>{file.path}</span>
                      <span className="shrink-0 typography-micro text-muted-foreground">{formatSize(file.size)}</span>
                    </label>
                  ))}
                </ScrollableOverlay>
              )}
              {loaded.truncated && <p className="typography-meta text-muted-foreground">{t('machineWork.send.filesTruncated')}</p>}
              {!loaded.routeIsSecure && loaded.files.length > 0 && <p className="typography-meta text-[var(--status-warning-text)]">{t('machineWork.send.insecureRoute')}</p>}
              {loaded.routeIsSecure && picked.size > 0 && <p className="typography-meta text-muted-foreground">{t('machineWork.send.filesNote')}</p>}
            </section>
          </div>
        )}
        <div role="status" className={failureText ? 'min-h-lh typography-meta text-destructive' : 'min-h-lh typography-meta text-muted-foreground'}>
          {failureText ? <p dir="auto">{failureText.text}</p> : busy && machine ? <p dir="auto">{t('machineWork.send.sending', { machine: machine.name })}</p> : null}
        </div>
        <DialogFooter>
          {sent ? (
            <>
              <Button variant="outline" onClick={onClose}>{t('machineWork.close')}</Button>
              <Button onClick={openThere}>{t('machineWork.send.openThere')}</Button>
            </>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={() => (machine ? setMachine(null) : onClose())}>
                {machine ? t('machineWork.back') : t('machineWork.close')}
              </Button>
              {machine && (
                <Button onClick={() => void send()} disabled={busy || !loaded || machine.reach !== 'online'}>
                  <span className="size-4">{busy && <Spinner aria-hidden />}</span>
                  {t('machineWork.send.submit')}
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
