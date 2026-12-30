import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { machineRequestErrorText } from '@/components/sections/machines/machine-error';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Radio } from '@/components/ui/radio';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { useKeptProjectProgress } from '@/hooks/useKeptProjectProgress';
import { useMachines } from '@/hooks/useMachines';
import { useSendProjectChoices } from '@/hooks/useSendProjectChoices';
import { useI18n } from '@/lib/i18n';
import type { NodeMark } from '@/lib/locations/nodes-store';
import { sendProjectToMachine } from '@/lib/locations/machine-work-api';
import { bindSatelliteProject, MachineRequestError } from '@/lib/locations/nodes-api';
import { nodeDirectoryKey } from '@/lib/locations/location';
import { normalizePath } from '@/lib/pathNormalization';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useUIStore } from '@/stores/useUIStore';
import { guardGuestPageLeave } from '@/lib/guests/page-dirty';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { MachinePicker } from './MachinePicker';
import { openMachineWorkDialog, type ProjectUseNext } from './machineWorkDialogState';

type Sent = { key: string; written: number; kept: string[] };

const CHOICE_ROW = 'flex min-w-0 items-center gap-2 py-1';

const formatSize = (bytes: number) => (bytes < 1024 ? `${bytes} B` : `${Math.ceil(bytes / 1024)} KB`);

export function UseProjectOnMachineDialog({ directory, label, machineId = null, next, onClose }: {
  directory: string;
  label: string;
  machineId?: string | null;
  next?: ProjectUseNext;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const machines = useMachines();
  const filesAllowed = useEnterprisePolicyStore((state) => state.remoteMachineFiles);
  const [chosenId, setChosenId] = React.useState<string | null>(machineId);
  const machine = machines.find((entry) => entry.id === chosenId) ?? null;
  const { loaded, target, selectTarget, picked, setPicked, error, setError } = useSendProjectChoices(machine?.id ?? null, directory);
  const [keep, setKeep] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [sent, setSent] = React.useState<Sent | null>(null);
  const { project: satellite, setProject: setSatellite, preparing, error: progressError } = useKeptProjectProgress(machine?.id ?? null);
  const switchId = React.useId();
  const projectId = useProjectsStore((state) => state.projects.find((project) => normalizePath(project.path) === normalizePath(directory))?.id ?? null);
  const refusal = error instanceof MachineRequestError && error.code === 'insecure_route';
  const keyChanged = loaded?.fileSealError === 'machine_key_changed' || error instanceof MachineRequestError && error.code === 'machine_key_changed';
  const routeIsSecure = loaded?.routeIsSecure === true && !refusal && !keyChanged;
  const canSendFiles = filesAllowed && routeIsSecure;
  const noCheckoutYet = loaded?.kept && loaded.checkouts.length === 0;
  const setMachine = (entry: NodeMark | null) => {
    setKeep(false);
    setError(null);
    setChosenId(entry?.id ?? null);
  };

  const continueThere = (id: string, key: string, openDraft = false) => {
    if (next?.kind === 'move') {
      openMachineWorkDialog({ kind: 'move-session', sessionId: next.sessionId, title: next.title, machineId: id });
      return true;
    }
    if (next?.kind === 'draft') {
      const draft = useSessionUIStore.getState().newSessionDraft;
      if (draft?.open && draft.draftId === next.draftId && !draft.pendingWorktreeRequestId && !draft.bootstrapPendingDirectory) {
        useSessionUIStore.getState().setNewSessionDraftTarget({ projectId: next.projectId, directoryOverride: key }, { force: true });
        onClose();
        return true;
      }
    }
    if (!openDraft) return false;
    onClose();
    guardGuestPageLeave(() => {
      useUIStore.getState().closeMainSurfaces();
      if (projectId) useProjectsStore.getState().setActiveProjectIdOnly(projectId);
      useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: projectId, directoryOverride: key });
    });
    return true;
  };

  const submit = async () => {
    if (!machine || machine.reach !== 'online' || !loaded || busy) return;
    if (noCheckoutYet) {
      setSatellite({ identity: loaded.identity, state: 'unknown', directory: null, fetchedAt: null, error: null, files: [] });
      return;
    }
    const isCurrentRuntime = captureRuntimeInstance();
    setBusy(true);
    setError(null);
    try {
      const files = canSendFiles ? Array.from(picked) : [];
      if (keep && !loaded.kept) {
        const result = await bindSatelliteProject(machine.id, { directory, files });
        if (!isCurrentRuntime()) return;
        const project = result.satellite.find((entry) => entry.identity === loaded.identity);
        if (!project) throw new Error('The machine did not return the project it keeps');
        if (project.state === 'ready' && project.directory && !project.keptFiles?.length && continueThere(machine.id, nodeDirectoryKey(machine.id, project.directory))) return;
        setSatellite(project);
        return;
      }
      const result = await sendProjectToMachine(machine.id, {
        directory,
        files: loaded.kept ? [] : files,
        target: target === 'clone' ? { kind: 'clone' } : { kind: 'existing', directory: target },
      });
      if (!isCurrentRuntime()) return;
      if (result.kept.length > 0 || !continueThere(machine.id, result.key)) setSent(result);
    } catch (failure) {
      if (isCurrentRuntime()) setError(failure);
    } finally {
      setBusy(false);
    }
  };

  const togglePick = (file: string, on: boolean) => setPicked((current) => {
    const next = new Set(current);
    if (on) next.add(file);
    else next.delete(file);
    return next;
  });

  const insecureText = machine ? t('machineWork.send.insecureRoute', { machine: machine.name }) : '';
  let unavailableText = insecureText;
  if (loaded?.fileSealError === 'unavailable') unavailableText = t('machineWork.failed');
  if (keyChanged && machine) unavailableText = t('machineWork.send.keyChanged', { machine: machine.name });
  const failureText = error && !refusal
    ? keyChanged ? (loaded ? null : unavailableText) : machineRequestErrorText(t, error, 'machineWork.failed').text
    : null;
  const readyKey = sent?.key ?? (satellite?.state === 'ready' && satellite.directory && machine ? nodeDirectoryKey(machine.id, satellite.directory) : null);
  const keptFiles = sent?.kept ?? satellite?.keptFiles ?? [];

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-md" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{machine ? t('machineWork.send.titleTo', { project: label, machine: machine.name }) : t('machineWork.send.title', { project: label })}</DialogTitle>
          <DialogDescription>{t('machineWork.send.description')}</DialogDescription>
        </DialogHeader>
        {readyKey && machine ? (
          <div className="flex items-start gap-2">
            <Icon name="check" className="mt-0.5 size-4 shrink-0 text-[var(--status-success-text)]" />
            <div className="min-w-0">
              <p className="typography-ui-label">
                {sent && sent.written > 0 && sent.kept.length === 0
                  ? t('machineWork.send.readyWithFiles', { machine: machine.name })
                  : t('machineWork.send.ready', { machine: machine.name })}
              </p>
              {keptFiles.length > 0 && (
                <p className="wrap-anywhere typography-meta text-muted-foreground">
                  {t(keptFiles.length === 1 ? 'machineWork.send.keptFile' : 'machineWork.send.keptFiles', {
                    machine: machine.name, count: keptFiles.length, files: keptFiles.join(', '),
                  })}
                </p>
              )}
            </div>
          </div>
        ) : satellite ? (
          <div role="status" className="space-y-1 typography-meta text-muted-foreground">
            <p>{preparing && machine ? t('machineWork.send.preparing', { machine: machine.name }) : t(`settings.machines.satellite.state.${satellite.state}`)}</p>
            {satellite.error && <p dir="auto">{satellite.error}</p>}
            {satellite.refusedFiles?.map(({ path, reason, code }) => <p key={path} dir="auto"><bdi>{path}</bdi>: {code === 'insecure_route' ? insecureText : reason}</p>)}
            {progressError && <p>{t('settings.machines.requestFailed')}</p>}
          </div>
        ) : !machine ? (
          <MachinePicker onPick={setMachine} />
        ) : !loaded ? (
          <div className="flex min-h-24 items-center justify-center">{!error && <Spinner aria-label={t('machineWork.loading')} />}</div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1">
              {loaded.checkouts.length > 0 && <p className="typography-meta text-muted-foreground">{t('machineWork.send.exists', { machine: machine.name })}</p>}
              {loaded.kept ? <p className="typography-meta text-muted-foreground">{t('machineWork.send.alreadyKept', { machine: machine.name })}</p> : (
                <>
                  <label htmlFor={switchId} className="flex items-center gap-2 typography-ui-label">
                    <Switch id={switchId} checked={keep} onCheckedChange={(on) => {
                      if (on && target === 'clone' && loaded.checkouts.length > 0) setPicked(new Set());
                      setKeep(on);
                    }} disabled={busy} />
                    {t('machineWork.send.keep')}
                  </label>
                  <p className="typography-meta text-muted-foreground">{t('machineWork.send.keepHint')}</p>
                </>
              )}
            </div>
            {!noCheckoutYet && <section className="space-y-1">
              <h3 className="typography-meta text-muted-foreground">{t('machineWork.send.where')}</h3>
              {loaded.checkouts.map((checkout) => (
                <label key={checkout.directory} className={CHOICE_ROW}>
                  <Radio checked={!keep && target === checkout.directory} onChange={() => selectTarget(checkout.directory)} disabled={busy || keep} ariaLabel={checkout.directory} />
                  <span className="min-w-0 truncate typography-ui-label" dir="ltr" title={checkout.directory}>{checkout.directory}</span>
                </label>
              ))}
              {loaded.checkouts.length > 0 && !loaded.kept ? (
                <label className={CHOICE_ROW}>
                  <Radio checked={!keep && target === 'clone'} onChange={() => selectTarget('clone')} disabled={busy || keep} ariaLabel={t('machineWork.send.freshClone')} />
                  <span className="typography-ui-label">{t('machineWork.send.freshClone')}</span>
                </label>
              ) : loaded.checkouts.length === 0 ? (
                <p className="typography-meta text-muted-foreground">{t('machineWork.send.cloneHint', { machine: machine.name, repository: loaded.identity })}</p>
              ) : null}
            </section>}
            {!loaded.kept && <section className="space-y-1">
              <h3 className="typography-meta text-muted-foreground">{t('machineWork.send.files')}</h3>
              {loaded.files.length === 0 ? (
                <p className="typography-meta text-muted-foreground">{t('machineWork.send.noFiles')}</p>
              ) : (
                <ScrollableOverlay outerClassName="max-h-44" className="flex flex-col" disableHorizontal>
                  {loaded.files.map((file) => (
                    <label key={file.path} className={CHOICE_ROW}>
                      <Checkbox checked={canSendFiles && picked.has(file.path)} onChange={(on) => togglePick(file.path, on)} disabled={busy || !canSendFiles} ariaLabel={file.path} />
                      <span className="min-w-0 flex-1 truncate typography-ui-label" dir="ltr" title={file.path}>{file.path}</span>
                      <span className="shrink-0 typography-micro text-muted-foreground">{formatSize(file.size)}</span>
                    </label>
                  ))}
                </ScrollableOverlay>
              )}
              {loaded.truncated && <p className="typography-meta text-muted-foreground">{t('machineWork.send.filesTruncated')}</p>}
              {!filesAllowed ? <p className="typography-meta text-muted-foreground">{t('settings.machines.satellite.filesBlocked')}</p>
                : !routeIsSecure ? <p className="typography-meta text-[var(--status-warning-text)]">{unavailableText}</p>
                  : picked.size > 0 && <p className="typography-meta text-muted-foreground">{t('machineWork.send.filesNote')}</p>}
            </section>}
          </div>
        )}
        <div role="status" className={failureText ? 'min-h-lh typography-meta text-destructive' : 'min-h-lh typography-meta text-muted-foreground'}>
          {failureText ? <p dir="auto">{failureText}</p> : busy && machine ? <p dir="auto">{t('machineWork.send.sending', { machine: machine.name })}</p> : null}
        </div>
        <DialogFooter>
          {satellite || readyKey ? (
            <>
              <Button variant="ghost" onClick={onClose}>{t('machineWork.close')}</Button>
              {readyKey && machine && <Button onClick={() => continueThere(machine.id, readyKey, true)}>
                {next?.kind === 'move' ? t('machineWork.move.submit') : t('machineWork.send.openThere')}
              </Button>}
            </>
          ) : (
            <>
              <Button variant="ghost" disabled={busy} onClick={() => (machine ? setMachine(null) : onClose())}>
                {machine ? t('machineWork.back') : t('machineWork.close')}
              </Button>
              {machine && (
                <Button onClick={() => void submit()} disabled={busy || !loaded || machine.reach !== 'online'} aria-busy={busy || undefined}>
                  <ButtonFeedback state={busy ? 'pending' : null}>{t('machineWork.send.submit', { machine: machine.name })}</ButtonFeedback>
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
