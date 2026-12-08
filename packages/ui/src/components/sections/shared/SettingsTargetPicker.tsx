import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { MobileDraftMachineSheet } from '@/components/chat/composer/ui/DraftMachinePicker';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useConfirmSnippetReplacement } from '@/components/sections/snippets/useConfirmSnippetReplacement';
import { useI18n } from '@/lib/i18n';
import { isVSCodeRuntime } from '@/lib/desktop';
import type { SettingsPageMeta } from '@/lib/settings/metadata';
import { cn } from '@/lib/utils';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { captureSettingsTarget, selectSettingsTarget, settingsTarget, SettingsTargetSelection } from '@/lib/settings/machine-target';
import { useAgentsStore } from '@/stores/useAgentsStore';
import { useCommandsStore } from '@/stores/useCommandsStore';
import { useLoadMachineMarks } from '@/hooks/useMachines';
import { useMcpConfigStore } from '@/stores/useMcpConfigStore';
import { useSkillsStore } from '@/stores/useSkillsStore';

export function SettingsTargetSelectionProvider({ children }: { children: React.ReactNode }) {
  const { confirmReplacement, dialog } = useConfirmSnippetReplacement();
  useLoadMachineMarks(!isVSCodeRuntime());
  const select = async (machine: string | null, directory: string | null) => {
    const target = settingsTarget();
    if (target.machine === machine && target.directory === directory) return;
    const active = captureSettingsTarget();
    if (!await confirmReplacement() || !active()) return;
    useAgentsStore.setState({ selectedAgentName: null, agentDraft: null });
    useCommandsStore.setState({ selectedCommandName: null, commandDraft: null });
    useSkillsStore.setState({ selectedSkillName: null, skillDraft: null });
    useMcpConfigStore.setState({ selectedMcpName: null, mcpDraft: null });
    selectSettingsTarget(machine, directory);
  };
  return <SettingsTargetSelection.Provider value={select}>{children}{dialog}</SettingsTargetSelection.Provider>;
}

function SettingsMachinePicker({ mobile, machine }: { mobile: boolean; machine: string | null }) {
  const { t } = useI18n();
  const nodes = useNodesStore((state) => state.nodes);
  const select = React.useContext(SettingsTargetSelection);
  const [open, setOpen] = React.useState(false);
  const choose = (id: string) => {
    if (id !== (machine ?? 'local')) select?.(id === 'local' ? null : id, null);
  };
  const name = (id: string | null) => id ? nodes.get(id)?.name || id : t('settings.machines.thisComputer');
  const label = (id: string | null) => (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <Icon name={id ? 'server' : 'computer'} className="size-3.5 shrink-0 text-muted-foreground" />
      <span dir="auto" className="truncate">{name(id)}</span>
    </span>
  );
  if (mobile) return (
    <>
      <button type="button" className={cn(dropdownTriggerVariants({ size: 'touch' }), 'max-w-full normal-case tracking-normal')}
        aria-label={t('desktopHostSwitcher.title')} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        {label(machine)}<Icon name="arrow-down-s" className="size-4" />
      </button>
      <MobileDraftMachineSheet open={open} onClose={() => setOpen(false)} selectedValue={machine ?? 'local'} onSelect={choose}
        options={[{ id: 'local', label: name(null), isLocal: true }, ...[...nodes.keys()].map((id) => ({ id, label: name(id) }))]} />
    </>
  );
  return (
    <Select value={machine ?? 'local'} onValueChange={choose}>
      <SelectTrigger aria-label={t('desktopHostSwitcher.title')} className="min-w-0 max-w-full normal-case tracking-normal">
        <SelectValue>{label(machine)}</SelectValue>
      </SelectTrigger>
      <SelectContent fitContent>
        <SelectItem value="local">{label(null)}</SelectItem>
        {[...nodes.keys()].map((id) => <SelectItem key={id} value={id}>{label(id)}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function SettingsMachineMark({ machine }: { machine: string }) {
  const name = useNodesStore((state) => state.nodes.get(machine)?.name || machine);
  return (
    <span className="inline-flex min-w-0 items-center gap-1 typography-meta font-normal normal-case tracking-normal text-muted-foreground">
      <Icon name="server" className="size-3 shrink-0" /><span dir="auto" className="truncate">{name}</span>
    </span>
  );
}

export function SettingsNavGroup({ group, first, mobile, machine, children }: {
  group: SettingsPageMeta['group']; first: boolean; mobile: boolean; machine: string | null; children: React.ReactNode;
}) {
  const { t } = useI18n();
  const scoped = !isVSCodeRuntime() && (group === 'opencode' || group === 'content');
  return (
    <div className="space-y-0.5">
      <div className={cn(
        'flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-3 pb-1 text-muted-foreground sm:px-2 sm:pb-0.5',
        mobile ? 'typography-micro font-semibold uppercase tracking-wide' : 'typography-ui-label font-medium',
        first ? 'pt-1' : 'pt-4 sm:pt-3',
      )}>
        {t(`settings.view.nav.group.${group}`)}
        {scoped && group === 'opencode' && <SettingsMachinePicker mobile={mobile} machine={machine} />}
        {scoped && group === 'content' && machine && <SettingsMachineMark machine={machine} />}
      </div>
      <div className={cn('space-y-0.5', scoped && machine && 'border-s border-edge-strong')}>{children}</div>
    </div>
  );
}
