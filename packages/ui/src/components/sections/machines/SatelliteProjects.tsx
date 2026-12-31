import React from 'react';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { toast } from '@/components/ui';
import { useI18n } from '@/lib/i18n';
import { unbindSatelliteProject, type Machine, type SatelliteProject } from '@/lib/locations/nodes-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { openExternalUrl } from '@/lib/url';
import { cn } from '@/lib/utils';
import { machineRequestErrorText } from './machine-error';
import { browserCanOpen } from './machine-row-text';
import { isSatelliteFresh, satelliteTone, signInHostOf } from './satellite-readiness';

interface SatelliteProjectsProps {
  machine: Machine;
  onChange: (id: string, change: (previous: Machine | undefined) => Machine | null | undefined) => void;
}

const projectState = (project: SatelliteProject, now: number) => (project.state === 'ready' && !isSatelliteFresh(project, now) ? 'stale' : project.state);

export function SatelliteProjects({ machine, onChange }: SatelliteProjectsProps) {
  const { t } = useI18n();
  const [removing, setRemoving] = React.useState<string | null>(null);
  const projects = [...new Map(machine.satellite.map((project) => [project.identity, project])).values()];
  const directUrl = machine.routes.find((route) => route.kind === 'direct')?.url ?? undefined;
  const openUrl = directUrl && browserCanOpen(directUrl, globalThis.location?.hostname ?? '') ? directUrl : undefined;
  const now = Date.now();

  const replace = (satellite: SatelliteProject[]) => onChange(machine.id, (previous) => previous && { ...previous, satellite });

  const unbind = async (identity: string) => {
    if (removing) return;
    const isCurrentRuntime = captureRuntimeInstance();
    setRemoving(identity);
    try {
      const { satellite } = await unbindSatelliteProject(machine.id, identity);
      if (isCurrentRuntime()) replace(satellite);
    } catch (failure) {
      if (!isCurrentRuntime()) return;
      const { text, diagnostic } = machineRequestErrorText(t, failure, 'settings.machines.requestFailed');
      toast.error(text, { description: diagnostic });
    } finally {
      setRemoving(null);
    }
  };

  if (projects.length === 0) return null;

  return (
    <div className="space-y-1.5" data-settings-item="machines.satellite">
      <div className="flex min-h-6 items-center gap-1.5">
        <span className="typography-micro font-medium text-muted-foreground">{t('settings.machines.satellite.title')}</span>
        <SettingsInfoHint>{t('settings.machines.satellite.info')}</SettingsInfoHint>
      </div>
      {projects.map((project) => {
        const state = projectState(project, now);
        return (
          <div key={project.identity} className="flex items-start gap-2">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2">
                <span dir="ltr" title={project.identity} className="truncate typography-ui-label">{project.identity}</span>
                <span className={cn('shrink-0 rounded px-1.5 typography-micro', satelliteTone[state])}>{t(`settings.machines.satellite.state.${state}`)}</span>
              </div>
              {project.files.length > 0 && (
                <p className="truncate typography-meta text-muted-foreground" dir="ltr" title={project.files.join(', ')}>{project.files.join(', ')}</p>
              )}
              {project.state === 'needs_sign_in' && (
                <div className="flex flex-wrap items-center gap-x-2 typography-meta text-[var(--status-warning-text)]">
                  <span dir="auto">{t('settings.machines.satellite.signIn', { host: signInHostOf(project.identity), machine: machine.name })}</span>
                  {openUrl && <Button type="button" variant="link" size="xs" className="h-auto px-0" onClick={() => void openExternalUrl(openUrl)}>{t('settings.machines.openTab')}</Button>}
                </div>
              )}
              {project.state === 'failed' && project.error && (
                <p className="whitespace-pre-wrap break-words typography-meta text-muted-foreground" dir="ltr">{project.error}</p>
              )}
              {state === 'files_refused' && project.refusedFiles?.map(({ path, reason, code }) => {
                const message = code === 'insecure_route' ? t('machineWork.send.insecureRoute', { machine: machine.name }) : reason;
                return <p key={path} className="truncate typography-meta text-muted-foreground" dir="auto" title={`${path}: ${message}`}><bdi>{path}</bdi>: {message}</p>;
              })}
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="shrink-0"
              aria-busy={removing === project.identity || state === 'removing'}
              disabled={removing !== null || state === 'removing'}
              aria-label={t('settings.machines.satellite.unbind', { project: project.identity })}
              onClick={() => void unbind(project.identity)}
            >
              <ButtonFeedback state={(removing === project.identity || state === 'removing') ? 'pending' : null}>{t('settings.machines.satellite.stop')}</ButtonFeedback>
            </Button>
          </div>
        );
      })}
    </div>
  );
}
