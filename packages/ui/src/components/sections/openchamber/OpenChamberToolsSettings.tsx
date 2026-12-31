import * as React from 'react';
import { useVideoModel } from '@/hooks/useVideoModel';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { SettingsChipGroup, SettingsControlGroup, SettingsNewBadge, SettingsSection } from '@/components/sections/shared/SettingsSection';
import { SettingsInfoHint } from '@/components/sections/shared/SettingsInfoHint';
import { Switch } from '@/components/ui/switch';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { shouldDismissDropdown } from '@/components/ui/dropdown-navigation';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ModelSelector } from '@/components/sections/agents/ModelSelector';
import { BUILTIN_BROWSER_PROVIDER, browserProviderGuests } from '@/lib/guests/browser-providers';
import { loadGuestCatalog } from '@/lib/guests/load-catalog';
import { useGuestsStore } from '@/lib/guests/store';
import { opencodeClient } from '@/lib/opencode/client';
import { updateDesktopSettings } from '@/lib/persistence';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { useAgentMemoryStore } from '@/stores/useAgentMemoryStore';
import { parseModelIdentifier } from '@/lib/modelIdentifier';
import { useUIStore } from '@/stores/useUIStore';
import { useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useManagedByText } from '@/hooks/useManagedByText';
import { cn } from '@/lib/utils';
import { useI18n } from '@/lib/i18n';
import { isDesktopShell } from '@/lib/desktop';

type WorkflowAutoApproveMode = 'ask' | 'leads' | 'all';

interface ToolRowProps {
  icon: IconName;
  title: string;
  summary: string;
  ariaLabel: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  settingsItem: string;
  children?: React.ReactNode;
  reveals?: readonly string[];
  managedBy?: string | null;
}

const TOOL_LIST_CLASS = 'max-w-[44rem] space-y-1';
const TOOL_OPTION_TRIGGER_CLASS = 'ms-auto w-auto min-w-0 max-w-[16rem]';

const ToolRow: React.FC<ToolRowProps> = ({ icon, title, summary, ariaLabel, checked, onChange, settingsItem, children, reveals = [], managedBy = null }) => (
  <div className="py-2">
    <div data-settings-item={settingsItem} className="flex items-start gap-3">
      <Switch
        checked={checked}
        onCheckedChange={onChange}
        disabled={managedBy !== null}
        aria-label={ariaLabel}
        className="mt-0.5 data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50"
      />
      <Icon name={icon} className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <div
            className={cn('min-w-0 truncate typography-ui-label text-foreground', managedBy === null && 'cursor-pointer')}
            onClick={managedBy === null ? () => onChange(!checked) : undefined}
          >
            {title}
          </div>
          <SettingsNewBadge items={checked ? [settingsItem] : [settingsItem, ...reveals]} />
        </div>
        <p className="typography-meta text-muted-foreground">{summary}</p>
        {managedBy ? <p className="typography-meta text-muted-foreground">{managedBy}</p> : null}
      </div>
    </div>
    {children}
  </div>
);

const ToolOption: React.FC<{ settingsItem: string; label: string; info?: string; children: React.ReactNode }> = ({ settingsItem, label, info, children }) => (
  <div data-settings-item={settingsItem} className="mt-2 flex min-w-0 items-center gap-2 ps-[4.25rem] pointer-coarse:ps-[4.75rem]">
    <span className="truncate typography-meta text-muted-foreground">{label}</span>
    <SettingsNewBadge items={[settingsItem]} />
    {info ? <SettingsInfoHint>{info}</SettingsInfoHint> : null}
    {children}
  </div>
);

function VideoModelField() {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const { config, models, saving, choose } = useVideoModel();
  const select = (value: string | null) => {
    setOpen(false);
    void choose(value);
  };
  const label = t('settings.openchamber.tools.videoModel.label');
  const selected = models?.find(item => item.value === config?.model);
  const placeholder = config === null || models === null ? t('settings.openchamber.tools.imageModel.loadFailed')
    : !config || !models ? t('common.loading')
    : config.disabled ? t('common.unavailable')
    : !models.length ? t('settings.openchamber.tools.videoModel.empty') : t('chat.modelControls.default');
  return (
    <div data-settings-item="sessions.agent-video-model" className="flex min-w-0 items-center gap-3 py-2">
      <Icon name="file-video" className="size-4 shrink-0 text-muted-foreground" />
      <span className="typography-ui-label">{label}</span>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={label} className={dropdownTriggerVariants({ className: TOOL_OPTION_TRIGGER_CLASS })}
            disabled={!config || config.disabled || saving || (!models?.length && !config.model)}>
            <span className="truncate">{selected?.name ?? (config?.model
              ? t('settings.openchamber.tools.imageModel.unavailable', { model: config.model }) : placeholder)}</span>
            <Icon name="arrow-down-s" className="size-4 shrink-0" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent portalToBody align="end" className="flex max-h-[min(var(--available-height),24rem)] w-[min(23rem,var(--available-width))] flex-col overflow-hidden p-0">
          <Command onKeyDown={event => { if (!shouldDismissDropdown(event)) event.stopPropagation(); }}>
            <CommandInput autoFocus placeholder={t('chat.modelControls.searchModels')} />
            <CommandList>
              <CommandEmpty>{t('multirun.modelMultiSelect.search.noResults')}</CommandEmpty>
              <CommandItem onSelect={() => select(null)}>
                {t('chat.modelControls.default')}
                {!config?.model && <Icon name="check" className="ms-auto size-4" />}
              </CommandItem>
              {models?.map(item => (
                <CommandItem key={item.value} value={`${item.name} ${item.value}`} onSelect={() => select(item.value)}>
                  <span className="truncate">{item.name}</span>
                  <span className="truncate text-muted-foreground">{item.providerID}</span>
                  {selected === item && <Icon name="check" className="ms-auto size-4" />}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export const OpenChamberToolsSettings: React.FC = () => {
  const runtime = React.useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const { t } = useI18n();
  const agentControlToolEnabled = useUIStore((state) => state.agentControlToolEnabled);
  const setAgentControlToolEnabled = useUIStore((state) => state.setAgentControlToolEnabled);
  const agentScheduleToolEnabled = useUIStore((state) => state.agentScheduleToolEnabled);
  const setAgentScheduleToolEnabled = useUIStore((state) => state.setAgentScheduleToolEnabled);
  const agentWebToolEnabled = useUIStore((state) => state.agentWebToolEnabled);
  const setAgentWebToolEnabled = useUIStore((state) => state.setAgentWebToolEnabled);
  const browserProvider = useUIStore((state) => state.browserProvider);
  const setBrowserProvider = useUIStore((state) => state.setBrowserProvider);
  const agentBrowserSharesLogins = useUIStore((state) => state.agentBrowserSharesLogins);
  const setAgentBrowserSharesLogins = useUIStore((state) => state.setAgentBrowserSharesLogins);
  const guests = useGuestsStore((state) => state.guests);
  const agentMemoryToolEnabled = useUIStore((state) => state.agentMemoryToolEnabled);
  const agentMemoryAvailable = useUIStore((state) => state.agentMemoryFeatureAvailable);
  const setAgentMemoryToolEnabled = useUIStore((state) => state.setAgentMemoryToolEnabled);
  const agentMemoryDreamingEnabled = useUIStore((state) => state.agentMemoryDreamingEnabled);
  const setAgentMemoryDreamingEnabled = useUIStore((state) => state.setAgentMemoryDreamingEnabled);
  const agentMemoryDreamingModel = useUIStore((state) => state.agentMemoryDreamingModel);
  const setAgentMemoryDreamingModel = useUIStore((state) => state.setAgentMemoryDreamingModel);
  const agentMemoryDreamingVariant = useUIStore((state) => state.agentMemoryDreamingVariant);
  const setAgentMemoryDreamingVariant = useUIStore((state) => state.setAgentMemoryDreamingVariant);
  const agentKnowledgeToolEnabled = useUIStore((state) => state.agentKnowledgeToolEnabled);
  const setAgentKnowledgeToolEnabled = useUIStore((state) => state.setAgentKnowledgeToolEnabled);
  const agentNotifyToolEnabled = useUIStore((state) => state.agentNotifyToolEnabled);
  const setAgentNotifyToolEnabled = useUIStore((state) => state.setAgentNotifyToolEnabled);
  const agentUsageToolEnabled = useUIStore((state) => state.agentUsageToolEnabled);
  const setAgentUsageToolEnabled = useUIStore((state) => state.setAgentUsageToolEnabled);
  const agentTerminalToolEnabled = useUIStore((state) => state.agentTerminalToolEnabled);
  const setAgentTerminalToolEnabled = useUIStore((state) => state.setAgentTerminalToolEnabled);
  const agentActionsToolEnabled = useUIStore((state) => state.agentActionsToolEnabled);
  const setAgentActionsToolEnabled = useUIStore((state) => state.setAgentActionsToolEnabled);
  const agentRenderToolEnabled = useUIStore((state) => state.agentRenderToolEnabled);
  const setAgentRenderToolEnabled = useUIStore((state) => state.setAgentRenderToolEnabled);
  const agentImageToolEnabled = useUIStore((state) => state.agentImageToolEnabled);
  const setAgentImageToolEnabled = useUIStore((state) => state.setAgentImageToolEnabled);
  const agentImageModel = useUIStore((state) => state.agentImageModel);
  const setAgentImageModel = useUIStore((state) => state.setAgentImageModel);
  const agentSecretToolEnabled = useUIStore((state) => state.agentSecretToolEnabled);
  const setAgentSecretToolEnabled = useUIStore((state) => state.setAgentSecretToolEnabled);
  const agentWorkflowAvailable = useUIStore((state) => state.agentWorkflowFeatureAvailable);
  const agentWorkflowToolEnabled = useUIStore((state) => state.agentWorkflowToolEnabled);
  const setAgentWorkflowToolEnabled = useUIStore((state) => state.setAgentWorkflowToolEnabled);
  const agentWorkflowAutoApprove = useUIStore((state) => state.agentWorkflowAutoApprove);
  const agentWorkflowAutoApproveLeads = useUIStore((state) => state.agentWorkflowAutoApproveLeads);
  const workflowAutoApproveMode: WorkflowAutoApproveMode = agentWorkflowAutoApprove ? 'all' : agentWorkflowAutoApproveLeads ? 'leads' : 'ask';
  const workflowPolicy = useEnterprisePolicyStore((state) => state.workflows);
  const managedBy = useManagedByText();
  const autoApproveManaged = workflowPolicy.autoApprove !== null;

  const handleAgentControlToolChange = React.useCallback((enabled: boolean) => {
    setAgentControlToolEnabled(enabled);
    void updateDesktopSettings({ agentControlToolEnabled: enabled });
  }, [setAgentControlToolEnabled]);

  const handleAgentScheduleToolChange = React.useCallback((enabled: boolean) => {
    setAgentScheduleToolEnabled(enabled);
    void updateDesktopSettings({ agentScheduleToolEnabled: enabled });
  }, [setAgentScheduleToolEnabled]);

  const handleAgentWebToolChange = React.useCallback((enabled: boolean) => {
    setAgentWebToolEnabled(enabled);
    void updateDesktopSettings({ agentWebToolEnabled: enabled });
  }, [setAgentWebToolEnabled]);

  const handleAgentNotifyToolChange = React.useCallback((enabled: boolean) => {
    setAgentNotifyToolEnabled(enabled);
    void updateDesktopSettings({ agentNotifyToolEnabled: enabled });
  }, [setAgentNotifyToolEnabled]);

  const handleAgentUsageToolChange = React.useCallback((enabled: boolean) => {
    setAgentUsageToolEnabled(enabled);
    void updateDesktopSettings({ agentUsageToolEnabled: enabled });
  }, [setAgentUsageToolEnabled]);

  const handleAgentTerminalToolChange = React.useCallback((enabled: boolean) => {
    setAgentTerminalToolEnabled(enabled);
    void updateDesktopSettings({ agentTerminalToolEnabled: enabled });
  }, [setAgentTerminalToolEnabled]);

  const handleAgentActionsToolChange = React.useCallback((enabled: boolean) => {
    setAgentActionsToolEnabled(enabled);
    void updateDesktopSettings({ agentActionsToolEnabled: enabled });
  }, [setAgentActionsToolEnabled]);

  const handleAgentRenderToolChange = React.useCallback((enabled: boolean) => {
    setAgentRenderToolEnabled(enabled);
    void updateDesktopSettings({ agentRenderToolEnabled: enabled });
  }, [setAgentRenderToolEnabled]);

  const handleAgentImageToolChange = React.useCallback((enabled: boolean) => {
    setAgentImageToolEnabled(enabled);
    void updateDesktopSettings({ agentImageToolEnabled: enabled });
  }, [setAgentImageToolEnabled]);

  const handleAgentImageModelChange = React.useCallback((value: string) => {
    setAgentImageModel(value);
    void updateDesktopSettings({ agentImageModel: value });
  }, [setAgentImageModel]);

  const [imageModels, setImageModels] = React.useState<{ status: 'loading' | 'failed' } | { status: 'ready'; models: Array<{ value: string; name: string; providerID: string }> }>({ status: 'loading' });
  React.useEffect(() => {
    let cancelled = false;
    opencodeClient.listMediaModels('image').then(
      (models) => { if (!cancelled) setImageModels({ status: 'ready', models }); },
      () => { if (!cancelled) setImageModels({ status: 'failed' }); },
    );
    return () => { cancelled = true; };
  }, []);
  const imageModelOptions = imageModels.status === 'ready' ? imageModels.models : [];
  const imageModelKnown = imageModelOptions.some((model) => model.value === agentImageModel);

  const handleAgentSecretToolChange = React.useCallback((enabled: boolean) => {
    setAgentSecretToolEnabled(enabled);
    void updateDesktopSettings({ agentSecretToolEnabled: enabled });
  }, [setAgentSecretToolEnabled]);

  const handleAgentKnowledgeToolChange = React.useCallback((enabled: boolean) => {
    setAgentKnowledgeToolEnabled(enabled);
    void updateDesktopSettings({ agentKnowledgeToolEnabled: enabled });
  }, [setAgentKnowledgeToolEnabled]);

  const handleAgentWorkflowToolChange = React.useCallback((enabled: boolean) => {
    setAgentWorkflowToolEnabled(enabled);
    void updateDesktopSettings({ agentWorkflowToolEnabled: enabled });
  }, [setAgentWorkflowToolEnabled]);

  const handleWorkflowAutoApproveChange = React.useCallback((mode: WorkflowAutoApproveMode) => {
    const next = { agentWorkflowAutoApprove: mode === 'all', agentWorkflowAutoApproveLeads: mode === 'leads' };
    useUIStore.setState(next);
    void updateDesktopSettings(next);
  }, []);

  React.useEffect(() => {
    void loadGuestCatalog();
  }, []);
  const providerGuests = React.useMemo(() => browserProviderGuests(guests), [guests]);
  const providerValue = providerGuests.some((guest) => guest.id === browserProvider)
    ? browserProvider
    : BUILTIN_BROWSER_PROVIDER;

  const handleBrowserProviderChange = React.useCallback((value: string) => {
    setBrowserProvider(value);
    void updateDesktopSettings({ browserProvider: value });
  }, [setBrowserProvider]);

  const handleAgentMemoryToolChange = React.useCallback((enabled: boolean) => {
    setAgentMemoryToolEnabled(enabled);
    void updateDesktopSettings({ agentMemoryToolEnabled: enabled })
      .finally(() => {
        if (enabled) {
          void useAgentMemoryStore.getState().refresh();
        }
      });
  }, [setAgentMemoryToolEnabled]);

  const handleDreamingChange = React.useCallback((enabled: boolean) => {
    setAgentMemoryDreamingEnabled(enabled);
    void updateDesktopSettings({ agentMemoryDreamingEnabled: enabled });
  }, [setAgentMemoryDreamingEnabled]);

  const handleDreamingModelChange = React.useCallback((providerId: string, modelId: string) => {
    const value = providerId && modelId ? `${providerId}/${modelId}` : '';
    setAgentMemoryDreamingModel(value);
    setAgentMemoryDreamingVariant('');
    void updateDesktopSettings({ agentMemoryDreamingModel: value, agentMemoryDreamingVariant: '' });
  }, [setAgentMemoryDreamingModel, setAgentMemoryDreamingVariant]);

  const handleDreamingVariantChange = React.useCallback((variant: string | undefined) => {
    setAgentMemoryDreamingVariant(variant ?? '');
    void updateDesktopSettings({ agentMemoryDreamingVariant: variant ?? '' });
  }, [setAgentMemoryDreamingVariant]);

  const dreamingModel = parseModelIdentifier(agentMemoryDreamingModel) ?? { providerId: '', modelId: '' };

  return (
    <SettingsSection title={t('settings.openchamber.tools.title')} contentClassName="space-y-6">
      <SettingsControlGroup title={t('settings.openchamber.tools.group.work')} contentClassName={TOOL_LIST_CLASS}>
        <ToolRow
          icon="node-tree"
          settingsItem="sessions.agent-control-tool"
          checked={agentControlToolEnabled}
          onChange={handleAgentControlToolChange}
          title={t('settings.openchamber.tools.name.control')}
          summary={t('settings.openchamber.tools.field.agentControlToolSummary')}
          ariaLabel={t('settings.openchamber.tools.field.agentControlToolAria')}
        />
        {agentWorkflowAvailable ? (
          <ToolRow
            icon="flow-chart"
            settingsItem="sessions.agent-workflow-tool"
            checked={agentWorkflowToolEnabled}
            onChange={handleAgentWorkflowToolChange}
            title={t('settings.openchamber.tools.name.workflow')}
            summary={t('settings.openchamber.tools.field.agentWorkflowToolSummary')}
            ariaLabel={t('settings.openchamber.tools.field.agentWorkflowToolAria')}
            reveals={['sessions.agent-workflow-auto-approve']}
            managedBy={workflowPolicy.enabled ? null : managedBy}
          >
            {agentWorkflowToolEnabled ? (
              <div data-settings-item="sessions.agent-workflow-auto-approve" className="mt-2 flex min-w-0 items-center gap-2 ps-[4.25rem] pointer-coarse:ps-[4.75rem]">
                <span className="truncate typography-meta text-muted-foreground">
                  {t('settings.openchamber.tools.workflowAutoApprove.label')}
                </span>
                <SettingsChipGroup
                  value={workflowAutoApproveMode}
                  onChange={handleWorkflowAutoApproveChange}
                  aria-label={t('settings.openchamber.tools.workflowAutoApprove.label')}
                  options={[
                    { value: 'ask', label: t('settings.openchamber.tools.workflowAutoApprove.ask'), disabled: autoApproveManaged },
                    { value: 'leads', label: t('settings.openchamber.tools.workflowAutoApprove.leads'), disabled: autoApproveManaged },
                    { value: 'all', label: t('settings.openchamber.tools.workflowAutoApprove.all'), disabled: autoApproveManaged },
                  ]}
                />
                <SettingsNewBadge items={['sessions.agent-workflow-auto-approve']} />
                <SettingsInfoHint>{t('settings.openchamber.tools.workflowAutoApprove.info')}</SettingsInfoHint>
                {autoApproveManaged ? <span className="truncate typography-meta text-muted-foreground">{managedBy}</span> : null}
              </div>
            ) : null}
          </ToolRow>
        ) : null}
        <ToolRow
          icon="calendar-schedule"
          settingsItem="sessions.agent-schedule-tool"
          checked={agentScheduleToolEnabled}
          onChange={handleAgentScheduleToolChange}
          title={t('settings.openchamber.tools.name.schedule')}
          summary={t('settings.openchamber.tools.field.agentScheduleToolSummary')}
          ariaLabel={t('settings.openchamber.tools.field.agentScheduleToolAria')}
        />
        <ToolRow
          icon="global"
          settingsItem="sessions.agent-web-tool"
          reveals={['sessions.browser-provider', 'sessions.agent-browser-logins']}
          checked={agentWebToolEnabled}
          onChange={handleAgentWebToolChange}
          title={t('settings.openchamber.tools.name.web')}
          summary={t('settings.openchamber.tools.field.agentWebToolSummary')}
          ariaLabel={t('settings.openchamber.tools.field.agentWebToolAria')}
        >
          {agentWebToolEnabled ? (
            <ToolOption
              settingsItem="sessions.browser-provider"
              label={t('settings.openchamber.tools.browserProvider.label')}
              info={t('settings.openchamber.tools.browserProvider.info')}
            >
              <Select<string>
                value={providerValue}
                onValueChange={handleBrowserProviderChange}
                disabled={providerGuests.length === 0}
              >
                <SelectTrigger
                  className={TOOL_OPTION_TRIGGER_CLASS}
                  aria-label={t('settings.openchamber.tools.browserProvider.aria')}
                >
                  <SelectValue>
                    {(value) => (
                      value === BUILTIN_BROWSER_PROVIDER
                        ? t('settings.openchamber.tools.browserProvider.option.builtin')
                        : providerGuests.find((guest) => guest.id === value)?.name ?? null
                    )}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={BUILTIN_BROWSER_PROVIDER}>
                    {t('settings.openchamber.tools.browserProvider.option.builtin')}
                  </SelectItem>
                  {providerGuests.map((guest) => (
                    <SelectItem key={guest.id} value={guest.id}>{guest.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </ToolOption>
          ) : null}
          {agentWebToolEnabled && isDesktopShell() ? (
            <div data-settings-item="sessions.agent-browser-logins" className="mt-2 flex min-w-0 items-center gap-2 ps-[4.25rem] pointer-coarse:ps-[4.75rem]">
              <Switch
                checked={agentBrowserSharesLogins}
                onCheckedChange={setAgentBrowserSharesLogins}
                aria-label={t('settings.openchamber.tools.agentBrowserLogins.label')}
              />
              <span
                className="cursor-pointer truncate typography-meta text-muted-foreground"
                onClick={() => setAgentBrowserSharesLogins(!agentBrowserSharesLogins)}
              >
                {t('settings.openchamber.tools.agentBrowserLogins.label')}
              </span>
              <SettingsNewBadge items={['sessions.agent-browser-logins']} />
              <SettingsInfoHint>{t('settings.openchamber.tools.agentBrowserLogins.info')}</SettingsInfoHint>
            </div>
          ) : null}
        </ToolRow>
        <ToolRow
          icon="terminal-box"
          settingsItem="sessions.agent-terminal-tool"
          checked={agentTerminalToolEnabled}
          onChange={handleAgentTerminalToolChange}
          title={t('settings.openchamber.tools.field.agentTerminalTool')}
          summary={t('settings.openchamber.tools.field.agentTerminalToolSummary')}
          ariaLabel={t('settings.openchamber.tools.field.agentTerminalTool')}
        />
        <ToolRow
          icon="play"
          settingsItem="sessions.agent-actions-tool"
          checked={agentActionsToolEnabled}
          onChange={handleAgentActionsToolChange}
          title={t('settings.openchamber.tools.field.agentActionsTool')}
          summary={t('settings.openchamber.tools.field.agentActionsToolSummary')}
          ariaLabel={t('settings.openchamber.tools.field.agentActionsTool')}
        />
      </SettingsControlGroup>

      <SettingsControlGroup title={t('settings.openchamber.tools.group.chat')} contentClassName={TOOL_LIST_CLASS}>
        <ToolRow
          icon="bar-chart-box"
          settingsItem="sessions.agent-render-tool"
          checked={agentRenderToolEnabled}
          onChange={handleAgentRenderToolChange}
          title={t('settings.openchamber.tools.name.render')}
          summary={t('settings.openchamber.tools.field.agentRenderToolSummary')}
          ariaLabel={t('settings.openchamber.tools.field.agentRenderToolAria')}
        />
        <ToolRow
          icon="image"
          settingsItem="sessions.agent-image-tool"
          reveals={['sessions.agent-image-model']}
          checked={agentImageToolEnabled}
          onChange={handleAgentImageToolChange}
          title={t('settings.openchamber.tools.name.image')}
          summary={t('settings.openchamber.tools.field.agentImageToolSummary')}
          ariaLabel={t('settings.openchamber.tools.field.agentImageToolAria')}
        >
          {agentImageToolEnabled ? (
            <ToolOption
              settingsItem="sessions.agent-image-model"
              label={t('settings.openchamber.tools.imageModel.label')}
            >
              <Select<string>
                value={agentImageModel}
                onValueChange={handleAgentImageModelChange}
                disabled={imageModelOptions.length === 0}
              >
                <SelectTrigger
                  className={TOOL_OPTION_TRIGGER_CLASS}
                  aria-label={t('settings.openchamber.tools.imageModel.aria')}
                >
                  <SelectValue>
                    {(value) => {
                      if (imageModels.status === 'failed' && !value) return t('settings.openchamber.tools.imageModel.loadFailed');
                      if (imageModels.status === 'ready' && imageModelOptions.length === 0 && !value) return t('settings.openchamber.tools.imageModel.empty');
                      if (!value) return t('settings.openchamber.tools.imageModel.placeholder');
                      const known = imageModelOptions.find((model) => model.value === value);
                      if (known) return known.name;
                      return imageModels.status === 'ready'
                        ? t('settings.openchamber.tools.imageModel.unavailable', { model: value })
                        : value;
                    }}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {agentImageModel && !imageModelKnown && imageModels.status === 'ready' ? (
                    <SelectItem value={agentImageModel} disabled>
                      {t('settings.openchamber.tools.imageModel.unavailable', { model: agentImageModel })}
                    </SelectItem>
                  ) : null}
                  {imageModelOptions.map((model) => (
                    <SelectItem key={model.value} value={model.value}>
                      <span className="truncate">{model.name}</span>
                      <span className="ms-2 truncate typography-meta text-muted-foreground">{model.providerID}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </ToolOption>
          ) : null}
        </ToolRow>
        <VideoModelField key={runtime} />
        <ToolRow
          icon="shield-keyhole"
          settingsItem="sessions.agent-secret-tool"
          checked={agentSecretToolEnabled}
          onChange={handleAgentSecretToolChange}
          title={t('settings.openchamber.tools.name.secret')}
          summary={t('settings.openchamber.tools.field.agentSecretToolSummary')}
          ariaLabel={t('settings.openchamber.tools.field.agentSecretToolAria')}
        />
        <ToolRow
          icon="notification-3"
          settingsItem="sessions.agent-notify-tool"
          checked={agentNotifyToolEnabled}
          onChange={handleAgentNotifyToolChange}
          title={t('settings.openchamber.tools.name.notify')}
          summary={t('settings.openchamber.tools.field.agentNotifyToolSummary')}
          ariaLabel={t('settings.openchamber.tools.field.agentNotifyToolAria')}
        />
      </SettingsControlGroup>

      <SettingsControlGroup title={t('settings.openchamber.tools.group.knowledge')} contentClassName={TOOL_LIST_CLASS}>
        {agentMemoryAvailable ? (
          <ToolRow
            icon="brain"
            settingsItem="sessions.agent-memory-tool"
            reveals={['sessions.agent-memory-dreaming', 'sessions.agent-memory-dreaming-model']}
            checked={agentMemoryToolEnabled}
            onChange={handleAgentMemoryToolChange}
            title={t('settings.openchamber.tools.name.memory')}
            summary={t('settings.openchamber.tools.field.agentMemoryToolSummary')}
            ariaLabel={t('settings.openchamber.tools.field.agentMemoryToolAria')}
          >
            {agentMemoryToolEnabled ? (
              <div data-settings-item="sessions.agent-memory-dreaming" className="mt-2 flex min-w-0 items-center gap-2 ps-[4.25rem] pointer-coarse:ps-[4.75rem]">
                <Switch
                  checked={agentMemoryDreamingEnabled}
                  onCheckedChange={handleDreamingChange}
                  aria-label={t('settings.openchamber.tools.dreaming.aria')}
                />
                <span
                  className="cursor-pointer truncate typography-meta text-muted-foreground"
                  onClick={() => handleDreamingChange(!agentMemoryDreamingEnabled)}
                >
                  {t('settings.openchamber.tools.dreaming.label')}
                </span>
                <SettingsNewBadge items={['sessions.agent-memory-dreaming', 'sessions.agent-memory-dreaming-model']} />
                <SettingsInfoHint>{t('settings.openchamber.tools.dreaming.info')}</SettingsInfoHint>
                <div data-settings-item="sessions.agent-memory-dreaming-model" className="ms-auto flex min-w-0 items-center gap-2">
                  <ModelSelector
                    providerId={dreamingModel.providerId}
                    modelId={dreamingModel.modelId}
                    onChange={handleDreamingModelChange}
                    variant={agentMemoryDreamingVariant || undefined}
                    onVariantChange={handleDreamingVariantChange}
                    placeholder={t('settings.openchamber.tools.dreamingModel.default')}
                    className="min-w-0 max-w-[16rem]"
                    disabled={!agentMemoryDreamingEnabled}
                  />
                </div>
              </div>
            ) : null}
          </ToolRow>
        ) : null}
        <ToolRow
          icon="sticky-note"
          settingsItem="sessions.agent-knowledge-tool"
          checked={agentKnowledgeToolEnabled}
          onChange={handleAgentKnowledgeToolChange}
          title={t('settings.openchamber.tools.name.knowledge')}
          summary={t('settings.openchamber.tools.field.agentKnowledgeToolSummary')}
          ariaLabel={t('settings.openchamber.tools.field.agentKnowledgeToolAria')}
        />
        <ToolRow
          icon="bar-chart-2"
          settingsItem="sessions.agent-usage-tool"
          checked={agentUsageToolEnabled}
          onChange={handleAgentUsageToolChange}
          title={t('settings.openchamber.tools.name.usage')}
          summary={t('settings.openchamber.tools.field.agentUsageToolSummary')}
          ariaLabel={t('settings.openchamber.tools.field.agentUsageToolAria')}
        />
      </SettingsControlGroup>
    </SettingsSection>
  );
};
