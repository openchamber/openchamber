import React from 'react';
import { useI18n } from '@/lib/i18n';
import { isVSCodeRuntime } from '@/lib/desktop';
import { locationOf } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { selectSettingsTarget, useSettingsTarget } from '@/lib/settings/machine-target';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SettingsFieldRow, SETTINGS_SELECT_ROW_TRIGGER_CLASS } from './SettingsSection';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { getSettingsSnippetsStore } from '@/stores/useSnippetsStore';
import { SettingsDirectoryContext } from '@/hooks/useSettingsDirectory';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useAgentsStore } from '@/stores/useAgentsStore';
import { useCommandsStore } from '@/stores/useCommandsStore';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { useMcpConfigStore } from '@/stores/useMcpConfigStore';
import { MachineCredentialLock, useMachineSettingsSupport } from '@/hooks/useMachineSettingsSupport';

function switchTarget(machine: string | null, directory: string | null) {
  useAgentsStore.setState({ selectedAgentName: null, agentDraft: null });
  useCommandsStore.setState({ selectedCommandName: null, commandDraft: null });
  useSkillsStore.setState({ selectedSkillName: null, skillDraft: null });
  useMcpConfigStore.setState({ selectedMcpName: null, mcpDraft: null });
  selectSettingsTarget(machine, directory);
}

export function SettingsMachineTarget({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const nodes = useNodesStore((state) => state.nodes);
  const target = useSettingsTarget();
  const machine = target.machine;
  const { support, retry } = useMachineSettingsSupport(machine, target.available);
  const [pending, setPending] = React.useState<{ machine: string | null; directory: string | null; name: string } | null>(null);
  const select = (machine: string | null, directory: string | null) => {
    if (target.machine === machine && target.directory === directory) return;
    const editor = getSettingsSnippetsStore().getState();
    if (editor.editorDraft) setPending({ machine, directory, name: editor.selectedSnippetName ?? '' });
    else switchTarget(machine, directory);
  };
  if (isVSCodeRuntime()) return <>{children}</>;
  const machineName = target.machine ? nodes.get(target.machine)?.name || target.machine : t('settings.machines.thisComputer');
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex-none px-4">
        <SettingsFieldRow label={t('desktopHostSwitcher.title')}>
          <Select value={target.machine ?? 'local'} onValueChange={(id) => {
            if (!id) return;
            select(id === 'local' ? null : id, null);
          }}>
            <SelectTrigger className={SETTINGS_SELECT_ROW_TRIGGER_CLASS} aria-label={t('desktopHostSwitcher.title')}>
              <SelectValue>{machineName}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="local">{t('settings.machines.thisComputer')}</SelectItem>
              {[...nodes.values()].map((node) => <SelectItem key={node.id} value={node.id}>{node.name || node.id}</SelectItem>)}
            </SelectContent>
          </Select>
        </SettingsFieldRow>
        {target.directories.length || target.directory ? (
          <SettingsFieldRow label={t('settings.common.scope.project')}>
            <Select value={target.directory ?? 'machine-only'} onValueChange={(path) => { if (path) select(target.machine, path === 'machine-only' ? null : path); }}>
              <SelectTrigger className={SETTINGS_SELECT_ROW_TRIGGER_CLASS} aria-label={t('settings.shared.projectSelector.switchProjectAria')}>
                <SelectValue>{target.directory ? locationOf(target.directory).path : t('settings.common.scope.global')}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="machine-only">{t('settings.common.scope.global')}</SelectItem>
                {target.directories.map((path) => <SelectItem key={path} value={path}>{locationOf(path).path}</SelectItem>)}
              </SelectContent>
            </Select>
          </SettingsFieldRow>
        ) : null}
      </div>
      <div key={JSON.stringify([getRuntimeKey(), target.routeDirectory])} className="min-h-0 flex-1">
        {!target.available ? <p className="px-4 text-muted-foreground" role="status">{machineName}: {t('common.unavailable')}</p>
          : machine && support?.machine !== machine ? null
          : machine && support?.status === 'failed' ? <div className="px-4" role="status">{t('common.unavailable')} <Button size="sm" variant="ghost" onClick={retry}>{t('settings.machines.retry')}</Button></div>
          : machine && support?.status === 'unsupported' ? <p className="px-4 text-muted-foreground" role="status">{t('settings.machines.error.needs_update')}</p>
          : <MachineCredentialLock.Provider value={machine && support?.enterpriseMode !== false ? machineName : null}>
              <SettingsDirectoryContext.Provider value={target.routeDirectory}>{children}</SettingsDirectoryContext.Provider>
            </MachineCredentialLock.Provider>}
      </div>
      <Dialog open={pending !== null} onOpenChange={(open) => { if (!open) setPending(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t('settings.snippets.sidebar.dialog.discardTitle')}</DialogTitle>
            <DialogDescription>{t('settings.snippets.sidebar.dialog.discardDescription', { name: pending?.name ?? '' })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button size="sm" variant="ghost" onClick={() => setPending(null)}>{t('settings.common.actions.cancel')}</Button>
            <Button size="sm" onClick={() => {
              if (pending) {
                getSettingsSnippetsStore().getState().setEditorDraft(null);
                switchTarget(pending.machine, pending.directory);
              }
              setPending(null);
            }}>{t('settings.snippets.sidebar.dialog.discard')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
