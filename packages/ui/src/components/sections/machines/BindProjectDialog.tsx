import React from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { useI18n } from '@/lib/i18n';
import { useSatelliteFiles } from '@/hooks/useSatelliteFiles';
import { bindSatelliteProject, type Machine, type SatelliteProject } from '@/lib/locations/nodes-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { machineRequestErrorText } from './machine-error';

const REMOTE_DIRECTORY = /^\/(?:nodes|spaces)\//;

interface BindProjectDialogProps {
  machine: Machine;
  onClose: () => void;
  onBound: (satellite: SatelliteProject[]) => void;
}

export function BindProjectDialog({ machine, onClose, onBound }: BindProjectDialogProps) {
  const { t } = useI18n();
  const filesAllowed = useEnterprisePolicyStore((state) => state.remoteMachineFiles);
  const projects = useProjectsStore((state) => state.projects);
  const localProjects = React.useMemo(() => projects.filter((project) => !REMOTE_DIRECTORY.test(project.path)), [projects]);
  const [directory, setDirectory] = React.useState(localProjects[0]?.path ?? '');
  const { files, failed: filesFailed } = useSatelliteFiles(directory, filesAllowed);
  const [chosen, setChosen] = React.useState<Set<string> | null>(null);
  const picked = React.useMemo(() => chosen ?? new Set((files ?? []).filter((file) => file.suggested).map((file) => file.path)), [chosen, files]);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<string | null>(null);

  const label = (path: string) => localProjects.find((project) => project.path === path)?.label || path.split('/').filter(Boolean).pop() || path;

  const toggle = (path: string, checked: boolean) => {
    const next = new Set(picked);
    if (checked) next.add(path);
    else next.delete(path);
    setChosen(next);
  };

  const pickProject = (next: string | null) => {
    if (!next) return;
    setDirectory(next);
    setChosen(null);
  };

  const bind = async () => {
    const isCurrentRuntime = captureRuntimeInstance();
    setBusy(true);
    setFailure(null);
    try {
      const { satellite } = await bindSatelliteProject(machine.id, { directory, files: filesAllowed ? [...picked] : [] });
      if (isCurrentRuntime()) onBound(satellite);
    } catch (error) {
      if (isCurrentRuntime()) setFailure(machineRequestErrorText(t, error, 'settings.machines.requestFailed').text);
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (directory && !busy) void bind();
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="sm:max-w-lg" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{t('settings.machines.satellite.bindTitle', { name: machine.name })}</DialogTitle>
          <DialogDescription>{t('settings.machines.satellite.bindDescriptionPlain', { name: machine.name })}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          {localProjects.length === 0 ? (
            <p className="typography-meta text-muted-foreground">{t('settings.machines.satellite.noProjects')}</p>
          ) : (
            <Select value={directory} onValueChange={pickProject} disabled={busy}>
              <SelectTrigger className="w-full" aria-label={t('settings.machines.satellite.project')}>
                <SelectValue><span dir="auto">{label(directory)}</span></SelectValue>
              </SelectTrigger>
              <SelectContent>
                {localProjects.map((project) => (
                  <SelectItem key={project.id} value={project.path}><span dir="auto">{label(project.path)}</span></SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {directory && filesAllowed && (
            <div className="space-y-1.5">
              <p className="typography-ui-label">{t('settings.machines.satellite.files')}</p>
              <p className="typography-meta text-muted-foreground">{t('settings.machines.satellite.filesNote', { name: machine.name })}</p>
              {files === null && !filesFailed && <Spinner className="size-4" />}
              {filesFailed && <p role="status" className="typography-meta text-destructive">{t('settings.machines.satellite.filesFailed')}</p>}
              {files?.length === 0 && <p className="typography-meta text-muted-foreground">{t('settings.machines.satellite.filesEmpty')}</p>}
              {files && files.length > 0 && (
                <div className="max-h-48 space-y-1 overflow-y-auto">
                  {files.map((file) => (
                    <label key={file.path} className="flex min-h-7 items-center gap-2">
                      <Checkbox checked={picked.has(file.path)} onChange={(checked) => toggle(file.path, checked)} disabled={busy} ariaLabel={file.path} />
                      <span className="truncate typography-meta" dir="ltr" title={file.path}>{file.path}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
          {directory && !filesAllowed && <p className="typography-meta text-muted-foreground">{t('settings.machines.satellite.filesBlocked')}</p>}
          {failure && <p role="status" className="typography-meta text-destructive" dir="auto">{failure}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('settings.machines.cancel')}</Button>
            <Button type="submit" disabled={busy || !directory}>{t('settings.machines.satellite.bindSubmit')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
