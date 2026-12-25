import { cleanup, effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { BUILTIN_BROWSER_PROVIDER, browserProviderGuests } from "@/lib/guests/browser-providers";
import { useGuestsStore } from "@/lib/guests/store";
import { parseModelIdentifier } from "@/lib/modelIdentifier";
import { opencodeClient } from "@/lib/opencode/client";
import { updateDesktopSettings } from "@/lib/persistence";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Checkbox } from "./checkbox";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { ModelSelector } from "./model-selector";
import { Select } from "./select";
import type { SelectOption } from "./select";
import { SettingsInfoHint } from "./settings-info-hint";
import { SettingsChipGroup, SettingsControlGroup, SettingsNewBadge, SettingsSection } from "./settings-section";
import { Switch } from "./switch";

type WorkflowAutoApproveMode = "ask" | "leads" | "all";

export type WorkflowPolicy = {
  enabled: boolean;
  autoApprove: "never" | "leads" | "always" | null;
};

export type OpenChamberToolsSettingsProps = {
  workflowPolicy?: WorkflowPolicy;
  managedByText?: string;
  desktopShell?: boolean;
  loadGuestCatalog?: () => void | Promise<void>;
  refreshAgentMemory?: () => void | Promise<void>;
  testID?: string;
};

type ImageModel = { value: string; name: string; providerID: string };

type ImageModels = { status: "loading" | "failed" } | { status: "ready"; models: ImageModel[] };

type ToolRowProps = {
  icon: IconName;
  title: string;
  summary: string;
  ariaLabel: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  settingsItem: string;
  children?: JSX.Element;
  reveals?: readonly string[];
  managedBy?: string | null;
  base?: string;
};

type ToolOptionProps = {
  settingsItem: string;
  label: string;
  info?: string;
  mobileSizing?: boolean;
  children: JSX.Element;
  base?: string;
};

const NO_WORKFLOW_POLICY: WorkflowPolicy = { enabled: true, autoApprove: null };

const TOOL_LIST_CLASS = "max-w-[44rem] space-y-1";

const TOOL_OPTION_TRIGGER_CLASS = "ms-auto w-auto min-w-0 max-w-[16rem]";

const LABEL_CLASS = "min-w-0 truncate text-[16px] leading-[23px] md:text-[13.5px] md:leading-[20px] md:max-[1025px]:pointer-coarse:text-[16px] md:max-[1025px]:pointer-coarse:leading-[23px] text-foreground";

const MOBILE_TYPE_CLASS = "text-[16px] leading-[23px]";

const META_CLASS = "text-[16px] leading-[23px] md:text-[12.5px] md:leading-[18px] md:max-[1025px]:pointer-coarse:text-[16px] md:max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";

const itemID = (base: string | undefined, settingsItem: string, suffix = "") =>
  base ? `${base}-${settingsItem.replace(/^sessions\./, "")}${suffix}` : undefined;

function ToolRow(props: ToolRowProps) {
  const managedBy = () => props.managedBy ?? null;
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const typeClass = () => isMobile() ? MOBILE_TYPE_CLASS : "";
  return (
    <View testID={itemID(props.base, props.settingsItem)} class="py-2">
      <View class="flex items-start gap-3">
        <Icon name={props.icon} class="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <View class="min-w-0 flex-1">
          <View class="flex min-w-0 items-center gap-1.5">
            <Text class={`${LABEL_CLASS} ${typeClass()}`}>{props.title}</Text>
            <SettingsNewBadge items={props.checked ? [props.settingsItem] : [props.settingsItem, ...(props.reveals ?? [])]} />
          </View>
          <Text class={`${META_CLASS} ${typeClass()}`}>{props.summary}</Text>
          {managedBy() ? <Text class={`${META_CLASS} ${typeClass()}`}>{managedBy()}</Text> : null}
        </View>
        <Switch
          testID={itemID(props.base, props.settingsItem, "-switch")}
          checked={props.checked}
          onChange={props.onChange}
          disabled={managedBy() !== null}
          label={props.ariaLabel}
          class="mt-0.5"
        />
      </View>
      {props.children}
    </View>
  );
}

function ToolOption(props: ToolOptionProps) {
  return (
    <View testID={itemID(props.base, props.settingsItem)} class="mt-2 flex min-w-0 items-center gap-2 ps-7">
      <Text class={`truncate ${META_CLASS} ${props.mobileSizing ? `min-w-0 shrink ${MOBILE_TYPE_CLASS}` : ""}`}>{props.label}</Text>
      <SettingsNewBadge items={[props.settingsItem]} />
      {props.info ? <SettingsInfoHint
        testID={itemID(props.base, props.settingsItem, "-info")}
        className={props.mobileSizing ? "h-9 w-9" : undefined}
      >{props.info}</SettingsInfoHint> : null}
      {props.children}
    </View>
  );
}

export function OpenChamberToolsSettings(props: OpenChamberToolsSettingsProps) {
  const ui = <U,>(selector: (state: ReturnType<typeof useUIStore.getState>) => U) => select(useUIStore, selector);
  const isMobile = ui((state) => state.isMobile);
  const agentControlToolEnabled = ui((state) => state.agentControlToolEnabled);
  const agentScheduleToolEnabled = ui((state) => state.agentScheduleToolEnabled);
  const agentWebToolEnabled = ui((state) => state.agentWebToolEnabled);
  const browserProvider = ui((state) => state.browserProvider);
  const agentBrowserSharesLogins = ui((state) => state.agentBrowserSharesLogins);
  const guests = select(useGuestsStore, (state) => state.guests);
  const agentMemoryToolEnabled = ui((state) => state.agentMemoryToolEnabled);
  const agentMemoryAvailable = ui((state) => state.agentMemoryFeatureAvailable);
  const agentMemoryDreamingEnabled = ui((state) => state.agentMemoryDreamingEnabled);
  const agentMemoryDreamingModel = ui((state) => state.agentMemoryDreamingModel);
  const agentMemoryDreamingVariant = ui((state) => state.agentMemoryDreamingVariant);
  const agentKnowledgeToolEnabled = ui((state) => state.agentKnowledgeToolEnabled);
  const agentNotifyToolEnabled = ui((state) => state.agentNotifyToolEnabled);
  const agentUsageToolEnabled = ui((state) => state.agentUsageToolEnabled);
  const agentTerminalToolEnabled = ui((state) => state.agentTerminalToolEnabled);
  const agentActionsToolEnabled = ui((state) => state.agentActionsToolEnabled);
  const agentRenderToolEnabled = ui((state) => state.agentRenderToolEnabled);
  const agentImageToolEnabled = ui((state) => state.agentImageToolEnabled);
  const agentImageModel = ui((state) => state.agentImageModel);
  const agentSecretToolEnabled = ui((state) => state.agentSecretToolEnabled);
  const agentWorkflowAvailable = ui((state) => state.agentWorkflowFeatureAvailable);
  const agentWorkflowToolEnabled = ui((state) => state.agentWorkflowToolEnabled);
  const agentWorkflowAutoApprove = ui((state) => state.agentWorkflowAutoApprove);
  const agentWorkflowAutoApproveLeads = ui((state) => state.agentWorkflowAutoApproveLeads);
  const leadsAutoCompact = ui((state) => state.leadsAutoCompact);
  const workflowAutoApproveMode = (): WorkflowAutoApproveMode =>
    agentWorkflowAutoApprove() ? "all" : agentWorkflowAutoApproveLeads() ? "leads" : "ask";
  const workflowPolicy = () => props.workflowPolicy ?? NO_WORKFLOW_POLICY;
  const managedBy = () => props.managedByText ?? t("settings.enterprise.managedByAdministrator");
  const autoApproveManaged = () => workflowPolicy().autoApprove !== null;
  const base = () => props.testID;
  const state = () => snapshot(useUIStore);

  const handleAgentControlToolChange = (enabled: boolean) => {
    state().setAgentControlToolEnabled(enabled);
    void updateDesktopSettings({ agentControlToolEnabled: enabled });
  };

  const handleAgentScheduleToolChange = (enabled: boolean) => {
    state().setAgentScheduleToolEnabled(enabled);
    void updateDesktopSettings({ agentScheduleToolEnabled: enabled });
  };

  const handleAgentWebToolChange = (enabled: boolean) => {
    state().setAgentWebToolEnabled(enabled);
    void updateDesktopSettings({ agentWebToolEnabled: enabled });
  };

  const handleAgentNotifyToolChange = (enabled: boolean) => {
    state().setAgentNotifyToolEnabled(enabled);
    void updateDesktopSettings({ agentNotifyToolEnabled: enabled });
  };

  const handleAgentUsageToolChange = (enabled: boolean) => {
    state().setAgentUsageToolEnabled(enabled);
    void updateDesktopSettings({ agentUsageToolEnabled: enabled });
  };

  const handleAgentTerminalToolChange = (enabled: boolean) => {
    state().setAgentTerminalToolEnabled(enabled);
    void updateDesktopSettings({ agentTerminalToolEnabled: enabled });
  };

  const handleAgentActionsToolChange = (enabled: boolean) => {
    state().setAgentActionsToolEnabled(enabled);
    void updateDesktopSettings({ agentActionsToolEnabled: enabled });
  };

  const handleAgentRenderToolChange = (enabled: boolean) => {
    state().setAgentRenderToolEnabled(enabled);
    void updateDesktopSettings({ agentRenderToolEnabled: enabled });
  };

  const handleAgentImageToolChange = (enabled: boolean) => {
    state().setAgentImageToolEnabled(enabled);
    void updateDesktopSettings({ agentImageToolEnabled: enabled });
  };

  const handleAgentImageModelChange = (value: string) => {
    state().setAgentImageModel(value);
    void updateDesktopSettings({ agentImageModel: value });
  };

  const imageModels = signal<ImageModels>({ status: "loading" });
  let cancelled = false;
  cleanup(() => {
    cancelled = true;
  });
  let asked = false;
  effect(() => {
    if (!agentImageToolEnabled() || asked) return;
    asked = true;
    opencodeClient.listImageModels().then(
      (models) => {
        if (!cancelled) imageModels.set({ status: "ready", models });
      },
      () => {
        if (!cancelled) imageModels.set({ status: "failed" });
      },
    );
  });
  const imageModelOptions = (): ImageModel[] => {
    const current = imageModels();
    return current.status === "ready" ? current.models : [];
  };
  const imageModelKnown = () => imageModelOptions().some((model) => model.value === agentImageModel());

  const handleAgentSecretToolChange = (enabled: boolean) => {
    state().setAgentSecretToolEnabled(enabled);
    void updateDesktopSettings({ agentSecretToolEnabled: enabled });
  };

  const handleAgentKnowledgeToolChange = (enabled: boolean) => {
    state().setAgentKnowledgeToolEnabled(enabled);
    void updateDesktopSettings({ agentKnowledgeToolEnabled: enabled });
  };

  const handleAgentWorkflowToolChange = (enabled: boolean) => {
    state().setAgentWorkflowToolEnabled(enabled);
    void updateDesktopSettings({ agentWorkflowToolEnabled: enabled });
  };

  const handleWorkflowAutoApproveChange = (mode: WorkflowAutoApproveMode) => {
    const next = { agentWorkflowAutoApprove: mode === "all", agentWorkflowAutoApproveLeads: mode === "leads" };
    useUIStore.setState(next);
    void updateDesktopSettings(next);
  };

  const handleLeadsAutoCompactChange = (enabled: boolean) => {
    useUIStore.setState({ leadsAutoCompact: enabled });
    void updateDesktopSettings({ leadsAutoCompact: enabled });
  };

  void props.loadGuestCatalog?.();
  const providerGuests = () => browserProviderGuests(guests());
  const providerValue = () =>
    providerGuests().some((guest) => guest.id === browserProvider()) ? browserProvider() : BUILTIN_BROWSER_PROVIDER;
  const providerOptions = (): SelectOption[] => [
    { value: BUILTIN_BROWSER_PROVIDER, title: t("settings.openchamber.tools.browserProvider.option.builtin") },
    ...providerGuests().map((guest) => ({ value: guest.id, title: guest.name })),
  ];

  const handleBrowserProviderChange = (value: string) => {
    state().setBrowserProvider(value);
    void updateDesktopSettings({ browserProvider: value });
  };

  const handleBrowserLoginsChange = (enabled: boolean) => {
    state().setAgentBrowserSharesLogins(enabled);
  };

  const handleAgentMemoryToolChange = (enabled: boolean) => {
    state().setAgentMemoryToolEnabled(enabled);
    void updateDesktopSettings({ agentMemoryToolEnabled: enabled }).finally(() => {
      if (enabled) {
        void props.refreshAgentMemory?.();
      }
    });
  };

  const handleDreamingChange = (enabled: boolean) => {
    state().setAgentMemoryDreamingEnabled(enabled);
    void updateDesktopSettings({ agentMemoryDreamingEnabled: enabled });
  };

  const handleDreamingModelChange = (providerId: string, modelId: string) => {
    const value = providerId && modelId ? `${providerId}/${modelId}` : "";
    state().setAgentMemoryDreamingModel(value);
    state().setAgentMemoryDreamingVariant("");
    void updateDesktopSettings({ agentMemoryDreamingModel: value, agentMemoryDreamingVariant: "" });
  };

  const handleDreamingVariantChange = (variant: string | undefined) => {
    state().setAgentMemoryDreamingVariant(variant ?? "");
    void updateDesktopSettings({ agentMemoryDreamingVariant: variant ?? "" });
  };

  const dreamingModel = () => parseModelIdentifier(agentMemoryDreamingModel()) ?? { providerId: "", modelId: "" };

  const imageModelValueText = (): string => {
    const value = agentImageModel();
    const status = imageModels().status;
    if (status === "failed" && !value) return t("settings.openchamber.tools.imageModel.loadFailed");
    if (status === "ready" && imageModelOptions().length === 0 && !value) return t("settings.openchamber.tools.imageModel.empty");
    if (!value) return t("settings.openchamber.tools.imageModel.placeholder");
    const known = imageModelOptions().find((model) => model.value === value);
    if (known) return known.name;
    return status === "ready" ? t("settings.openchamber.tools.imageModel.unavailable", { model: value }) : value;
  };

  const imageOptions = (): SelectOption[] => {
    const value = agentImageModel();
    const unavailable: SelectOption[] =
      value && !imageModelKnown() && imageModels().status === "ready"
        ? [{ value, title: t("settings.openchamber.tools.imageModel.unavailable", { model: value }), disabled: true }]
        : [];
    return [...unavailable, ...imageModelOptions().map((model) => ({ value: model.value, title: model.name, rowText: `${model.name} ${model.providerID}` }))];
  };

  const renderImageOption = (option: SelectOption) => {
    const model = imageModelOptions().find((entry) => entry.value === option.value);
    if (!model) return <Text class="shrink">{option.title}</Text>;
    return (
      <View class="flex min-w-0 shrink items-center">
        <Text class="truncate">{model.name}</Text>
        <Text class={`ms-2 truncate ${META_CLASS}`}>{model.providerID}</Text>
      </View>
    );
  };

  return (
    <SettingsSection testID={props.testID} title={t("settings.openchamber.tools.title")} contentClass="space-y-6">
      <SettingsControlGroup
        testID={base() ? `${base()}-group-work` : undefined}
        title={t("settings.openchamber.tools.group.work")}
        contentClass={TOOL_LIST_CLASS}
      >
        <ToolRow
          base={base()}
          icon="node-tree"
          settingsItem="sessions.agent-control-tool"
          checked={agentControlToolEnabled()}
          onChange={handleAgentControlToolChange}
          title={t("settings.openchamber.tools.name.control")}
          summary={t("settings.openchamber.tools.field.agentControlToolSummary")}
          ariaLabel={t("settings.openchamber.tools.field.agentControlToolAria")}
        />
        {agentWorkflowAvailable() ? (
          <ToolRow
            base={base()}
            icon="flow-chart"
            settingsItem="sessions.agent-workflow-tool"
            checked={agentWorkflowToolEnabled()}
            onChange={handleAgentWorkflowToolChange}
            title={t("settings.openchamber.tools.name.workflow")}
            summary={t("settings.openchamber.tools.field.agentWorkflowToolSummary")}
            ariaLabel={t("settings.openchamber.tools.field.agentWorkflowToolAria")}
            reveals={["sessions.agent-workflow-auto-approve"]}
            managedBy={workflowPolicy().enabled ? null : managedBy()}
          >
            {agentWorkflowToolEnabled() ? (
              <View
                testID={itemID(base(), "sessions.agent-workflow-auto-approve")}
                class="mt-2 flex min-w-0 items-center gap-2 ps-7"
              >
                <Text class={`min-w-0 shrink truncate ${META_CLASS}`}>{t("settings.openchamber.tools.workflowAutoApprove.label")}</Text>
                <SettingsChipGroup
                  testID={itemID(base(), "sessions.agent-workflow-auto-approve", "-chips")}
                  class="min-w-auto shrink"
                  value={workflowAutoApproveMode()}
                  onChange={handleWorkflowAutoApproveChange}
                  accessibilityLabel={t("settings.openchamber.tools.workflowAutoApprove.label")}
                  options={[
                    { value: "ask", label: t("settings.openchamber.tools.workflowAutoApprove.ask"), disabled: autoApproveManaged() },
                    { value: "leads", label: t("settings.openchamber.tools.workflowAutoApprove.leads"), disabled: autoApproveManaged() },
                    { value: "all", label: t("settings.openchamber.tools.workflowAutoApprove.all"), disabled: autoApproveManaged() },
                  ]}
                />
                <SettingsNewBadge items={["sessions.agent-workflow-auto-approve"]} />
                <SettingsInfoHint testID={itemID(base(), "sessions.agent-workflow-auto-approve", "-info")}>
                  {t("settings.openchamber.tools.workflowAutoApprove.info")}
                </SettingsInfoHint>
                {autoApproveManaged() ? <Text class={`min-w-0 shrink truncate ${META_CLASS}`}>{managedBy()}</Text> : null}
              </View>
            ) : null}
          </ToolRow>
        ) : null}
        <ToolRow
          base={base()}
          icon="lead"
          settingsItem="sessions.lead-auto-compact"
          checked={leadsAutoCompact()}
          onChange={handleLeadsAutoCompactChange}
          title={t("settings.openchamber.tools.field.leadCompaction")}
          summary={t("settings.openchamber.tools.field.leadCompactionSummary")}
          ariaLabel={t("settings.openchamber.tools.field.leadCompactionAria")}
        />
        <ToolRow
          base={base()}
          icon="calendar-schedule"
          settingsItem="sessions.agent-schedule-tool"
          checked={agentScheduleToolEnabled()}
          onChange={handleAgentScheduleToolChange}
          title={t("settings.openchamber.tools.name.schedule")}
          summary={t("settings.openchamber.tools.field.agentScheduleToolSummary")}
          ariaLabel={t("settings.openchamber.tools.field.agentScheduleToolAria")}
        />
        <ToolRow
          base={base()}
          icon="global"
          settingsItem="sessions.agent-web-tool"
          reveals={["sessions.browser-provider", "sessions.agent-browser-logins"]}
          checked={agentWebToolEnabled()}
          onChange={handleAgentWebToolChange}
          title={t("settings.openchamber.tools.name.web")}
          summary={t("settings.openchamber.tools.field.agentWebToolSummary")}
          ariaLabel={t("settings.openchamber.tools.field.agentWebToolAria")}
        >
          {agentWebToolEnabled() ? (
            <ToolOption
              base={base()}
              settingsItem="sessions.browser-provider"
              mobileSizing={isMobile()}
              label={t("settings.openchamber.tools.browserProvider.label")}
              info={t("settings.openchamber.tools.browserProvider.info")}
            >
              <Select
                testID={itemID(base(), "sessions.browser-provider", "-select")}
                options={providerOptions()}
                value={providerValue()}
                onValueChange={handleBrowserProviderChange}
                disabled={providerGuests().length === 0}
                label={t("settings.openchamber.tools.browserProvider.aria")}
                renderValue={isMobile() ? (option) => (
                  <View class="min-w-0 flex-1 overflow-hidden">
                    <Text class={`truncate ${MOBILE_TYPE_CLASS}`}>{option?.title}</Text>
                  </View>
                ) : undefined}
                triggerClass={isMobile()
                  ? "ms-auto h-9 min-h-9 w-1/2 min-w-0 shrink-0"
                  : TOOL_OPTION_TRIGGER_CLASS}
              />
            </ToolOption>
          ) : null}
          {agentWebToolEnabled() && props.desktopShell === true ? (
            <View testID={itemID(base(), "sessions.agent-browser-logins")} class="mt-2 flex min-w-0 items-center gap-2 ps-7">
              <Checkbox
                testID={itemID(base(), "sessions.agent-browser-logins", "-checkbox")}
                checked={agentBrowserSharesLogins()}
                onChange={handleBrowserLoginsChange}
                ariaLabel={t("settings.openchamber.tools.agentBrowserLogins.label")}
              />
              <View
                testID={itemID(base(), "sessions.agent-browser-logins", "-label")}
                role="button"
                class="min-w-0"
                onPress={() => handleBrowserLoginsChange(!agentBrowserSharesLogins())}
              >
                <Text class={`truncate ${META_CLASS}`}>{t("settings.openchamber.tools.agentBrowserLogins.label")}</Text>
              </View>
              <SettingsNewBadge items={["sessions.agent-browser-logins"]} />
              <SettingsInfoHint testID={itemID(base(), "sessions.agent-browser-logins", "-info")}>
                {t("settings.openchamber.tools.agentBrowserLogins.info")}
              </SettingsInfoHint>
            </View>
          ) : null}
        </ToolRow>
        <ToolRow
          base={base()}
          icon="terminal-box"
          settingsItem="sessions.agent-terminal-tool"
          checked={agentTerminalToolEnabled()}
          onChange={handleAgentTerminalToolChange}
          title={t("settings.openchamber.tools.field.agentTerminalTool")}
          summary={t("settings.openchamber.tools.field.agentTerminalToolSummary")}
          ariaLabel={t("settings.openchamber.tools.field.agentTerminalTool")}
        />
        <ToolRow
          base={base()}
          icon="play"
          settingsItem="sessions.agent-actions-tool"
          checked={agentActionsToolEnabled()}
          onChange={handleAgentActionsToolChange}
          title={t("settings.openchamber.tools.field.agentActionsTool")}
          summary={t("settings.openchamber.tools.field.agentActionsToolSummary")}
          ariaLabel={t("settings.openchamber.tools.field.agentActionsTool")}
        />
      </SettingsControlGroup>

      <SettingsControlGroup
        testID={base() ? `${base()}-group-chat` : undefined}
        title={t("settings.openchamber.tools.group.chat")}
        contentClass={TOOL_LIST_CLASS}
      >
        <ToolRow
          base={base()}
          icon="bar-chart-box"
          settingsItem="sessions.agent-render-tool"
          checked={agentRenderToolEnabled()}
          onChange={handleAgentRenderToolChange}
          title={t("settings.openchamber.tools.name.render")}
          summary={t("settings.openchamber.tools.field.agentRenderToolSummary")}
          ariaLabel={t("settings.openchamber.tools.field.agentRenderToolAria")}
        />
        <ToolRow
          base={base()}
          icon="image"
          settingsItem="sessions.agent-image-tool"
          reveals={["sessions.agent-image-model"]}
          checked={agentImageToolEnabled()}
          onChange={handleAgentImageToolChange}
          title={t("settings.openchamber.tools.name.image")}
          summary={t("settings.openchamber.tools.field.agentImageToolSummary")}
          ariaLabel={t("settings.openchamber.tools.field.agentImageToolAria")}
        >
          {agentImageToolEnabled() ? (
            <ToolOption
              base={base()}
              settingsItem="sessions.agent-image-model"
              label={t("settings.openchamber.tools.imageModel.label")}
            >
              <Select
                testID={itemID(base(), "sessions.agent-image-model", "-select")}
                options={imageOptions()}
                value={agentImageModel()}
                onValueChange={handleAgentImageModelChange}
                disabled={imageModelOptions().length === 0}
                label={t("settings.openchamber.tools.imageModel.aria")}
                placeholder={imageModelValueText()}
                renderValue={() => <Text class="min-w-0 shrink truncate">{imageModelValueText()}</Text>}
                renderOption={renderImageOption}
                triggerClass={TOOL_OPTION_TRIGGER_CLASS}
              />
            </ToolOption>
          ) : null}
        </ToolRow>
        <ToolRow
          base={base()}
          icon="shield-keyhole"
          settingsItem="sessions.agent-secret-tool"
          checked={agentSecretToolEnabled()}
          onChange={handleAgentSecretToolChange}
          title={t("settings.openchamber.tools.name.secret")}
          summary={t("settings.openchamber.tools.field.agentSecretToolSummary")}
          ariaLabel={t("settings.openchamber.tools.field.agentSecretToolAria")}
        />
        <ToolRow
          base={base()}
          icon="notification-3"
          settingsItem="sessions.agent-notify-tool"
          checked={agentNotifyToolEnabled()}
          onChange={handleAgentNotifyToolChange}
          title={t("settings.openchamber.tools.name.notify")}
          summary={t("settings.openchamber.tools.field.agentNotifyToolSummary")}
          ariaLabel={t("settings.openchamber.tools.field.agentNotifyToolAria")}
        />
      </SettingsControlGroup>

      <SettingsControlGroup
        testID={base() ? `${base()}-group-knowledge` : undefined}
        title={t("settings.openchamber.tools.group.knowledge")}
        contentClass={TOOL_LIST_CLASS}
      >
        {agentMemoryAvailable() ? (
          <ToolRow
            base={base()}
            icon="brain"
            settingsItem="sessions.agent-memory-tool"
            reveals={["sessions.agent-memory-dreaming", "sessions.agent-memory-dreaming-model"]}
            checked={agentMemoryToolEnabled()}
            onChange={handleAgentMemoryToolChange}
            title={t("settings.openchamber.tools.name.memory")}
            summary={t("settings.openchamber.tools.field.agentMemoryToolSummary")}
            ariaLabel={t("settings.openchamber.tools.field.agentMemoryToolAria")}
          >
            {agentMemoryToolEnabled() ? (
              <View testID={itemID(base(), "sessions.agent-memory-dreaming")} class="mt-2 flex min-w-0 items-center gap-2 ps-7">
                <Checkbox
                  testID={itemID(base(), "sessions.agent-memory-dreaming", "-checkbox")}
                  checked={agentMemoryDreamingEnabled()}
                  onChange={handleDreamingChange}
                  ariaLabel={t("settings.openchamber.tools.dreaming.aria")}
                />
                <View
                  testID={itemID(base(), "sessions.agent-memory-dreaming", "-label")}
                  role="button"
                  class="min-w-0"
                  onPress={() => handleDreamingChange(!agentMemoryDreamingEnabled())}
                >
                  <Text class={`truncate ${META_CLASS}`}>{t("settings.openchamber.tools.dreaming.label")}</Text>
                </View>
                <SettingsNewBadge items={["sessions.agent-memory-dreaming", "sessions.agent-memory-dreaming-model"]} />
                <SettingsInfoHint testID={itemID(base(), "sessions.agent-memory-dreaming", "-info")}>
                  {t("settings.openchamber.tools.dreaming.info")}
                </SettingsInfoHint>
                <View
                  testID={itemID(base(), "sessions.agent-memory-dreaming-model")}
                  class="ms-auto flex min-w-0 items-center gap-2"
                >
                  <ModelSelector
                    testID={itemID(base(), "sessions.agent-memory-dreaming-model")}
                    providerId={dreamingModel().providerId}
                    modelId={dreamingModel().modelId}
                    onChange={handleDreamingModelChange}
                    variant={agentMemoryDreamingVariant() || undefined}
                    onVariantChange={handleDreamingVariantChange}
                    placeholder={t("settings.openchamber.tools.dreamingModel.default")}
                    class="min-w-0 max-w-[16rem]"
                    disabled={!agentMemoryDreamingEnabled()}
                  />
                </View>
              </View>
            ) : null}
          </ToolRow>
        ) : null}
        <ToolRow
          base={base()}
          icon="sticky-note"
          settingsItem="sessions.agent-knowledge-tool"
          checked={agentKnowledgeToolEnabled()}
          onChange={handleAgentKnowledgeToolChange}
          title={t("settings.openchamber.tools.name.knowledge")}
          summary={t("settings.openchamber.tools.field.agentKnowledgeToolSummary")}
          ariaLabel={t("settings.openchamber.tools.field.agentKnowledgeToolAria")}
        />
        <ToolRow
          base={base()}
          icon="bar-chart-2"
          settingsItem="sessions.agent-usage-tool"
          checked={agentUsageToolEnabled()}
          onChange={handleAgentUsageToolChange}
          title={t("settings.openchamber.tools.name.usage")}
          summary={t("settings.openchamber.tools.field.agentUsageToolSummary")}
          ariaLabel={t("settings.openchamber.tools.field.agentUsageToolAria")}
        />
      </SettingsControlGroup>
    </SettingsSection>
  );
}
