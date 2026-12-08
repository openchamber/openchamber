import { useHeavyRunQueue, type HeavyRun } from '@/hooks/useHeavyRunQueue';
import React from 'react';
import { useMachines } from '@/hooks/useMachines';
import { useI18n } from '@/lib/i18n';
import { Button } from '@/components/ui/button';
import { SettingsSection } from '@/components/sections/shared/SettingsSection';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { nodeIdOfLocation } from '@/lib/locations/location';

function RunRow({ run, directory }: { run: HeavyRun; directory?: string }) {
  const { t } = useI18n();
  const title = useGlobalSessionsStore(state => {
    const session = state.entityById.get(run.session);
    return session && nodeIdOfLocation(session.directory) === nodeIdOfLocation(directory ?? '') ? session.title : null;
  });
  const owner = title || run.session || `PID ${run.pid}`;
  return (
    <div className="flex min-w-0 items-baseline gap-2">
      <span dir="auto" className="truncate oc-ui-start-align" title={run.label}>{run.label}</span>
      <span dir="auto" className="truncate text-muted-foreground" title={owner}>{owner}</span>
      <span className="ms-auto shrink-0 text-muted-foreground">{t(run.state === 'waiting' ? 'sessions.scheduledTasks.dialog.status.queued' : run.state === 'reserved' ? 'desktopHostSwitcher.sshPhase.ready' : 'overview.section.running')}</span>
    </div>
  );
}

function Queue({ name, directory, refresh }: { name?: string; directory?: string; refresh: number }) {
  const { t } = useI18n();
  const data = useHeavyRunQueue(directory, refresh);
  const active = data && data !== 'unavailable' ? data.runs.filter(run => run.state !== 'waiting').length : 0;
  return (
    <div className="space-y-1 typography-ui-label">
      <div className="flex items-baseline gap-2">
        {name && <span dir="auto" className="truncate">{name}</span>}
        <span className="text-muted-foreground">{!data ? t('common.loading') : data === 'unavailable'
          ? t('common.unavailable') : t('overview.heavyRunSlots', { used: active, total: data.capacity })}</span>
      </div>
      {data && data !== 'unavailable' && data.runs.map(run => <RunRow key={run.id} run={run} directory={directory} />)}
    </div>
  );
}

export function HeavyRunsSettings() {
  const { t } = useI18n();
  const machines = useMachines();
  const [refresh, setRefresh] = React.useState(0);
  return (
    <SettingsSection settingsItem="sessions.heavy-runs" title={t('overview.heavyRuns')} headerAction={
      <Button variant="outline" size="sm" onClick={() => setRefresh(count => count + 1)}>{t('walkthrough.action.refresh')}</Button>
    }>
      <Queue name={machines.length ? t('chat.chatInput.machines.thisComputer') : undefined} refresh={refresh} />
      {machines.map(machine => <Queue key={machine.id} name={machine.name} directory={`/nodes/${machine.id}@settings`} refresh={refresh} />)}
    </SettingsSection>
  );
}
