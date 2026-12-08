import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useConfirmSnippetReplacement } from '@/components/sections/snippets/useConfirmSnippetReplacement';
import { useI18n } from '@/lib/i18n';
import { isVSCodeRuntime } from '@/lib/desktop';
import type { SettingsPageMeta } from '@/lib/settings/metadata';
import { cn } from '@/lib/utils';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { captureSettingsTarget, selectSettingsTarget, settingsTarget, settingsTargetArea, SettingsTargetSelection, type SettingsTargetArea, useSettingsTarget } from '@/lib/settings/machine-target';
import { useAgentsStore } from '@/stores/useAgentsStore';
import { useCommandsStore } from '@/stores/useCommandsStore';
import { useLoadMachineMarks, useMachines } from '@/hooks/useMachines';
import { useMcpConfigStore } from '@/stores/useMcpConfigStore';
import { useSkillsStore } from '@/stores/useSkillsStore';

export function SettingsTargetSelectionProvider({ children }: { children: React.ReactNode }) {
  const { confirmReplacement, dialog } = useConfirmSnippetReplacement();
  useLoadMachineMarks(!isVSCodeRuntime());
  const select = async (area: SettingsTargetArea, machine: string | null, directory: string | null) => {
    const target = settingsTarget(area);
    if (target.machine === machine && target.directory === directory) return;
    const active = captureSettingsTarget(area);
    if (area === 'library') {
      if (!await confirmReplacement() || !active()) return;
      useSkillsStore.setState({ selectedSkillName: null, skillDraft: null });
    } else if (area === 'opencode') {
      useAgentsStore.setState({ selectedAgentName: null, agentDraft: null });
      useCommandsStore.setState({ selectedCommandName: null, commandDraft: null });
      useMcpConfigStore.setState({ selectedMcpName: null, mcpDraft: null });
    }
    selectSettingsTarget(area, machine, directory);
  };
  return <SettingsTargetSelection.Provider value={select}>{children}{dialog}</SettingsTargetSelection.Provider>;
}

function useMachineName() {
  const { t } = useI18n();
  const nodes = useNodesStore((state) => state.nodes);
  return (id: string | null) => id ? nodes.get(id)?.name || id : t('settings.machines.thisComputer');
}

function MachineLabel({ machine, name }: { machine: string | null; name: string }) {
  return (
    <>
      <Icon name={machine ? 'server' : 'computer'} className="size-3 shrink-0" />
      <span dir="auto" className="truncate">{name}</span>
    </>
  );
}

const PICKER_HINT_KEYS = {
  opencode: 'settings.view.nav.machinePickerHint',
  library: 'settings.view.nav.libraryMachinePickerHint',
  usage: 'settings.usage.sidebar.machinePickerHint',
} as const;

export function SettingsMachinePicker({ area }: { area: SettingsTargetArea }) {
  const { t } = useI18n();
  const { machine } = useSettingsTarget(area);
  const nodes = useMachines();
  const name = useMachineName();
  const select = React.useContext(SettingsTargetSelection);
  const choose = (id: string) => {
    if (id !== (machine ?? 'local')) select?.(area, id === 'local' ? null : id, null);
  };
  const option = (id: string | null, online: boolean) => (
    <DropdownMenuRadioItem key={id ?? 'local'} value={id ?? 'local'} disabled={!online} closeOnClick className="items-center pointer-coarse:min-h-11">
      <span className={cn('size-1.5 shrink-0 rounded-full', online ? 'bg-[var(--status-success)]' : 'bg-muted-foreground')} aria-hidden />
      <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">{name(id)}</span>
      {!online && <span className="ms-auto ps-2 typography-meta text-muted-foreground">{t('settings.view.nav.machineOffline')}</span>}
    </DropdownMenuRadioItem>
  );
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={t(PICKER_HINT_KEYS[area], { machine: name(machine) })} className={cn(
              'oc-row-icon-button after:absolute after:top-auto! after:bottom-0! -my-0.5 -me-1 inline-flex min-w-0 items-center gap-1 rounded-md px-1 py-0.5 normal-case tracking-normal font-normal text-muted-foreground outline-hidden',
              'hover:bg-interactive-hover hover:text-foreground focus-visible:bg-interactive-hover focus-visible:text-foreground data-[popup-open]:bg-interactive-hover data-[popup-open]:text-foreground',
            )}>
              <MachineLabel machine={machine} name={name(machine)} />
              <Icon name="arrow-down-s" className="-ms-0.5 size-3 shrink-0" />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>{t(PICKER_HINT_KEYS[area], { machine: name(machine) })}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-max min-w-44 max-w-[min(20rem,calc(100vw-2rem))]">
        <DropdownMenuRadioGroup value={machine ?? 'local'} onValueChange={(value) => choose(String(value))}>
          {option(null, true)}
          {nodes.map((node) => option(node.id, node.reach === 'online'))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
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

export function SettingsNavGroup({ group, first, mobile, children }: {
  group: SettingsPageMeta['group']; first: boolean; mobile: boolean; children: React.ReactNode;
}) {
  const { t } = useI18n();
  const area = isVSCodeRuntime() ? null : settingsTargetArea(group);
  return (
    <div className="space-y-0.5">
      <div className={cn(
        'flex items-center justify-between gap-1 px-3 pb-1 text-muted-foreground sm:px-2 sm:pb-0.5',
        mobile ? 'typography-micro font-semibold uppercase tracking-wide' : 'typography-ui-label font-medium',
        first ? 'pt-1' : 'pt-4 sm:pt-3',
      )}>
        {area ? (
          <span className="grid shrink-0">
            <span className="col-start-1 row-start-1">{t(`settings.view.nav.group.${group}`)}</span>
            <span className="invisible col-start-1 row-start-1" aria-hidden>{t(`settings.view.nav.group.${group === 'opencode' ? 'content' : 'opencode'}`)}</span>
          </span>
        ) : <span className="shrink-0">{t(`settings.view.nav.group.${group}`)}</span>}
        {area && <SettingsMachinePicker area={area} />}
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}
