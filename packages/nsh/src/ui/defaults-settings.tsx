import { computed, signal, Text, View } from "nsh";

import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import { parseModelIdentifier } from "@/lib/modelIdentifier";
import { loadDesktopSettings, updateDesktopSettings } from "@/lib/persistence";
import { isAutoModel } from "@/lib/routing/autoModel";
import { selectConfigAgentsForDirectory, selectIsModelMissingFromCatalog, useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { AgentSelector } from "./commands-agent-selector";
import { CompactionSettings, type CompactionSettingsProps } from "./compaction-settings";
import { SettingsInlineLink } from "./jev-access-note";
import { ModelSelector } from "./model-selector";
import { liveProps } from "./live-props";
import { PermissionDefaultModeField, type PermissionDefaultModeFieldProps } from "./permission-default-mode-field";
import { SessionWarmingCheckbox } from "./session-warming-checkbox";
import { SessionWarmingModeField, type SessionWarmingModeFieldProps } from "./session-warming-mode-field";
import { SETTINGS_HELPER_CLASS, SettingsCheckboxRow, SettingsFieldRow, SettingsSection } from "./settings-section";

type ParsedModel = { providerId: string; modelId: string };

const getDisplayModel = (stored: string | undefined): ParsedModel => parseModelIdentifier(stored) ?? { providerId: "", modelId: "" };
const joinModel = (providerId: string, modelId: string) => (providerId && modelId ? `${providerId}/${modelId}` : undefined);
const trimmed = (value: string | undefined) => value?.trim() || undefined;
const primaryOnly = (agent: { mode?: string }) => isPrimaryMode(agent.mode);

const save = async (changes: Parameters<typeof updateDesktopSettings>[0], what: string) => {
  try {
    await updateDesktopSettings(changes);
  } catch (error) {
    console.warn(`Failed to save ${what}:`, error);
  }
};

export type DefaultsSettingsProps = {
  isVSCode?: boolean;
  chatsRoot?: string | null;
  sessionHasOwnModel?: boolean;
  sessionHasOwnAgent?: boolean;
  callableProviderIds?: string[] | null;
  permissionMode?: Omit<PermissionDefaultModeFieldProps, "agentName" | "testID">;
  testID?: string;
};

export function DefaultsSettings(props: DefaultsSettingsProps) {
  const chatsRoot = () => props.chatsRoot ?? null;
  const isVSCode = () => props.isVSCode ?? false;
  const chatDraftOpen = select(useSessionUIStore, (state) => (
    !state.currentSessionId && Boolean(state.newSessionDraft?.open) && state.newSessionDraft?.target === "chat"
  ));
  const currentSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const chatDraftKeepsModel = select(useConfigStore, (state) => {
    const chatsModel = chatDraftOpen() ? parseModelIdentifier(state.chatsDefaultModel) : null;
    return chatsModel !== null && !selectIsModelMissingFromCatalog(state, chatsRoot(), chatsModel.providerId, chatsModel.modelId);
  });
  const chatDraftKeepsAgent = select(useConfigStore, (state) => {
    if (!chatDraftOpen() || !state.chatsDefaultAgent) return false;
    const agents = selectConfigAgentsForDirectory(state, chatsRoot());
    return agents.length === 0 || agents.some((agent) => agent.name === state.chatsDefaultAgent);
  });
  const selectionIsManual = select(useConfigStore, (state) => state.selectionSource === "manual");
  const agentIsPicked = select(useConfigStore, (state) => state.agentSelectionSource === "manual");
  const pickedAgentPinsModel = select(useConfigStore, (state) => {
    if (state.agentSelectionSource !== "manual") return false;
    const agent = state.agents.find((candidate) => candidate.name === state.currentAgentName);
    return Boolean(agent?.model?.providerID && agent.model.id);
  });
  const chatHasOwnModel = () => pickedAgentPinsModel() || (selectionIsManual() && Boolean(currentSessionId()) && (props.sessionHasOwnModel ?? false));
  const chatHasOwnAgent = () => agentIsPicked() && Boolean(currentSessionId()) && (props.sessionHasOwnAgent ?? false);
  const modelsMetadata = select(useConfigStore, (state) => state.modelsMetadata);

  const defaultModel = signal<string | undefined>(undefined);
  const defaultVariant = signal<string | undefined>(undefined);
  const defaultAgent = signal<string | undefined>(undefined);
  const smallModelUseDefault = signal(true);
  const smallModelOverride = signal<string | undefined>(undefined);
  const smallModelVariant = signal<string | undefined>(undefined);
  const walkthroughModelOverride = signal<string | undefined>(undefined);
  const walkthroughModelVariant = signal<string | undefined>(undefined);
  const fallbackModel = signal<string | undefined>(undefined);
  const fallbackVariant = signal<string | undefined>(undefined);
  const chatsModel = signal<string | undefined>(undefined);
  const chatsVariant = signal<string | undefined>(undefined);
  const chatsAgent = signal<string | undefined>(undefined);
  const isLoading = signal(true);
  const providers = () => props.callableProviderIds ?? [];

  void loadDesktopSettings()
    .then((data) => {
      if (!data) return;
      const model = trimmed(data.defaultModel);
      const variant = trimmed(data.defaultVariant);
      const agent = trimmed(data.defaultAgent);
      if (model !== undefined) defaultModel.set(model);
      if (variant !== undefined) defaultVariant.set(variant);
      if (agent !== undefined) defaultAgent.set(agent);
      chatsModel.set(trimmed(data.chatsDefaultModel));
      chatsVariant.set(trimmed(data.chatsDefaultVariant));
      chatsAgent.set(trimmed(data.chatsDefaultAgent));
      if (data.smallModelUseDefault !== undefined) smallModelUseDefault.set(data.smallModelUseDefault);
      if (trimmed(data.smallModelOverride)) smallModelOverride.set(trimmed(data.smallModelOverride));
      if (trimmed(data.smallModelVariant)) smallModelVariant.set(trimmed(data.smallModelVariant));
      if (trimmed(data.walkthroughModelOverride)) walkthroughModelOverride.set(trimmed(data.walkthroughModelOverride));
      if (trimmed(data.walkthroughModelVariant)) walkthroughModelVariant.set(trimmed(data.walkthroughModelVariant));
      if (trimmed(data.fallbackModel)) fallbackModel.set(trimmed(data.fallbackModel));
      if (trimmed(data.fallbackVariant)) fallbackVariant.set(trimmed(data.fallbackVariant));
    })
    .catch((error: Error) => console.warn("Failed to load defaults settings:", error))
    .finally(() => isLoading.set(false));

  const parsedModel = computed(() => getDisplayModel(defaultModel()));
  const defaultModelMissing = select(useConfigStore, (state) => (
    selectIsModelMissingFromCatalog(state, undefined, parsedModel().providerId, parsedModel().modelId)
  ));
  const parsedChatsModel = computed(() => getDisplayModel(chatsModel()));
  const chatsModelNote = select(useConfigStore, (state) => {
    const root = chatsRoot();
    if (!root || !selectIsModelMissingFromCatalog(state, root, parsedChatsModel().providerId, parsedChatsModel().modelId)) return null;
    const global = parseModelIdentifier(state.settingsDefaultModel);
    return global && !selectIsModelMissingFromCatalog(state, root, global.providerId, global.modelId)
      ? "settings.openchamber.defaults.field.chatsModelUnavailableUsesGlobal" as const
      : "settings.openchamber.defaults.field.chatsModelUnavailable" as const;
  });

  const handleModelChange = (providerId: string, modelId: string) => {
    const value = joinModel(providerId, modelId);
    const config = snapshot(useConfigStore);
    defaultModel.set(value);
    defaultVariant.set(undefined);
    config.setSettingsDefaultVariant(undefined);
    config.setSettingsDefaultModel(value);
    if (!chatHasOwnModel() && !chatDraftKeepsModel()) {
      config.setCurrentVariant(undefined);
      if (providerId && modelId && (config.providers.some((provider) => provider.id === providerId) || isAutoModel(providerId, modelId))) {
        config.setProvider(providerId);
        config.setModel(modelId);
      }
    }
    void save({ defaultModel: value ?? "", defaultVariant: "" }, "default model");
  };
  const handleVariantChange = (value: string | undefined) => {
    const config = snapshot(useConfigStore);
    defaultVariant.set(value);
    config.setSettingsDefaultVariant(value);
    if (!chatHasOwnModel() && !chatDraftKeepsModel()) config.setCurrentVariantOverride(value ?? null, value);
    void save({ defaultVariant: value ?? "" }, "default variant");
  };
  const handleAgentChange = (agentName: string) => {
    const value = agentName || undefined;
    const config = snapshot(useConfigStore);
    defaultAgent.set(value);
    config.setSettingsDefaultAgent(value);
    if (agentName && !chatHasOwnAgent() && !chatDraftKeepsAgent()) config.setAgent(agentName, chatDraftKeepsModel() ? { keepModel: true } : undefined);
    void save({ defaultAgent: value ?? "" }, "default agent");
  };
  const handleChatsModelChange = (providerId: string, modelId: string) => {
    const value = joinModel(providerId, modelId);
    const config = snapshot(useConfigStore);
    chatsModel.set(value);
    chatsVariant.set(undefined);
    config.setChatsDefaultVariant(undefined);
    config.setChatsDefaultModel(value);
    void save({ chatsDefaultModel: value ?? "", chatsDefaultVariant: "" }, "chats default model");
  };
  const handleChatsVariantChange = (value: string | undefined) => {
    chatsVariant.set(value);
    snapshot(useConfigStore).setChatsDefaultVariant(value);
    void save({ chatsDefaultVariant: value ?? "" }, "chats default variant");
  };
  const handleChatsAgentChange = (agentName: string) => {
    const value = agentName || undefined;
    chatsAgent.set(value);
    snapshot(useConfigStore).setChatsDefaultAgent(value);
    void save({ chatsDefaultAgent: value ?? "" }, "chats default agent");
  };
  const handleOverride = (target: typeof smallModelOverride, variant: typeof smallModelVariant, keys: { model: "smallModelOverride" | "walkthroughModelOverride" | "fallbackModel"; variant: "smallModelVariant" | "walkthroughModelVariant" | "fallbackVariant" }) =>
    (providerId: string, modelId: string) => {
      const value = joinModel(providerId, modelId);
      target.set(value);
      variant.set(undefined);
      void save({ [keys.model]: value ?? "", [keys.variant]: "" }, keys.model);
    };
  const handleOverrideVariant = (variant: typeof smallModelVariant, key: "smallModelVariant" | "walkthroughModelVariant" | "fallbackVariant") =>
    (value: string | undefined) => {
      variant.set(value);
      void save({ [key]: value ?? "" }, key);
    };
  const isStructuredOutputCapable = (providerId: string, modelId: string) =>
    modelsMetadata().get(`${providerId}/${modelId}`)?.structured_output !== false;
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  return (
    <>
      {isLoading() ? null : (
        <View testID={props.testID}>
          <SettingsSection title={t("settings.openchamber.defaults.newSessionsTitle")}>
            <View>
              <SettingsFieldRow
                settingsItem="sessions.default-model"
                label={t("settings.openchamber.defaults.field.model")}
                description={defaultModelMissing()
                  ? <Text class="text-status-warning">{t("settings.openchamber.defaults.field.modelUnavailable")}</Text>
                  : undefined}
              >
                <ModelSelector
                  providerId={parsedModel().providerId}
                  modelId={parsedModel().modelId}
                  onChange={handleModelChange}
                  variant={defaultVariant()}
                  onVariantChange={handleVariantChange}
                  offerAuto
                />
              </SettingsFieldRow>
              <SettingsFieldRow settingsItem="sessions.default-agent" label={t("settings.openchamber.defaults.field.agent")}>
                <AgentSelector agentName={defaultAgent() || ""} onChange={handleAgentChange} filter={primaryOnly} />
              </SettingsFieldRow>
              {isVSCode() ? null : <PermissionDefaultModeField {...liveProps(() => props.permissionMode ?? {})} agentName={defaultAgent()} />}
            </View>
          </SettingsSection>

          {isVSCode() || !chatsRoot() ? null : (
            <SettingsSection title={t("settings.openchamber.defaults.chatsTitle")} info={t("settings.openchamber.defaults.chatsInfo")}>
              <View>
                <SettingsFieldRow
                  settingsItem="sessions.chats-default-model"
                  label={t("settings.openchamber.defaults.field.model")}
                  description={chatsModelNote() ? <Text class="text-status-warning">{t(chatsModelNote() ?? "settings.openchamber.defaults.field.chatsModelUnavailable")}</Text> : undefined}
                >
                  <ModelSelector
                    directory={chatsRoot()}
                    providerId={parsedChatsModel().providerId}
                    modelId={parsedChatsModel().modelId}
                    onChange={handleChatsModelChange}
                    variant={chatsVariant()}
                    onVariantChange={handleChatsVariantChange}
                    offerAuto
                  />
                </SettingsFieldRow>
                <SettingsFieldRow settingsItem="sessions.chats-default-agent" label={t("settings.openchamber.defaults.field.agent")}>
                  <AgentSelector directory={chatsRoot()} agentName={chatsAgent() || ""} onChange={handleChatsAgentChange} filter={primaryOnly} />
                </SettingsFieldRow>
              </View>
            </SettingsSection>
          )}

          <SettingsSection title={t("settings.layout.sessions.helperModels.title")} settingsItem="sessions.small-model" contentClass="space-y-2">
            <SettingsCheckboxRow
              settingsItem="sessions.small-model-use-default"
              checked={smallModelUseDefault()}
              onChange={(checked: boolean) => {
                smallModelUseDefault.set(checked);
                void save({ smallModelUseDefault: checked }, "small model preference");
              }}
              label={t("settings.openchamber.defaults.smallModel.useDefault")}
              ariaLabel={t("settings.openchamber.defaults.smallModel.useDefaultAria")}
              info={t("settings.openchamber.defaults.smallModel.description")}
            />
            <View>
              {!smallModelUseDefault() ? (
                <SettingsFieldRow label={t("settings.openchamber.defaults.smallModel.title")}>
                  <ModelSelector
                    providerId={getDisplayModel(smallModelOverride()).providerId}
                    modelId={getDisplayModel(smallModelOverride()).modelId}
                    onChange={handleOverride(smallModelOverride, smallModelVariant, { model: "smallModelOverride", variant: "smallModelVariant" })}
                    variant={smallModelVariant()}
                    onVariantChange={handleOverrideVariant(smallModelVariant, "smallModelVariant")}
                    allowedProviderIds={providers()}
                  />
                </SettingsFieldRow>
              ) : null}
              <SettingsFieldRow
                settingsItem="sessions.walkthrough-model"
                label={t("settings.openchamber.defaults.walkthroughModel.title")}
                info={t("settings.openchamber.defaults.walkthroughModel.description")}
              >
                <ModelSelector
                  providerId={getDisplayModel(walkthroughModelOverride()).providerId}
                  modelId={getDisplayModel(walkthroughModelOverride()).modelId}
                  onChange={handleOverride(walkthroughModelOverride, walkthroughModelVariant, { model: "walkthroughModelOverride", variant: "walkthroughModelVariant" })}
                  variant={walkthroughModelVariant()}
                  onVariantChange={handleOverrideVariant(walkthroughModelVariant, "walkthroughModelVariant")}
                  allowedProviderIds={providers()}
                  isModelAllowed={isStructuredOutputCapable}
                  placeholder={t("settings.openchamber.defaults.walkthroughModel.usesSmallModel")}
                />
              </SettingsFieldRow>
            </View>
          </SettingsSection>

          {isVSCode() ? null : (
            <SettingsSection title={t("settings.openchamber.defaults.usageLimitsTitle")} contentClass="space-y-1">
              <SettingsFieldRow
                settingsItem="sessions.fallback-model"
                label={t("settings.openchamber.defaults.field.fallbackModel")}
                info={t("settings.openchamber.defaults.field.fallbackModelInfo")}
              >
                <ModelSelector
                  providerId={getDisplayModel(fallbackModel()).providerId}
                  modelId={getDisplayModel(fallbackModel()).modelId}
                  onChange={handleOverride(fallbackModel, fallbackVariant, { model: "fallbackModel", variant: "fallbackVariant" })}
                  variant={fallbackVariant()}
                  onVariantChange={handleOverrideVariant(fallbackVariant, "fallbackVariant")}
                  allowedProviderIds={providers()}
                  placeholder={t("settings.openchamber.defaults.field.fallbackModelNone")}
                />
              </SettingsFieldRow>
              <View testID={part("usage-note")} class="flex-row flex-wrap items-baseline gap-x-1">
                <Text class={SETTINGS_HELPER_CLASS}>{t("settings.openchamber.defaults.usageLimits.accountSwitching")}</Text>
                <SettingsInlineLink textClass="text-[12.5px] leading-[18px]" onClick={() => snapshot(useUIStore).requestSettingsJump("providers")}>
                  {t("settings.openchamber.defaults.usageLimits.openProviders")}
                </SettingsInlineLink>
              </View>
            </SettingsSection>
          )}
        </View>
      )}
    </>
  );
}

export type SessionContextSettingsProps = {
  isVSCode?: boolean;
  compaction?: CompactionSettingsProps;
  warming?: SessionWarmingModeFieldProps;
};

export function SessionContextSettings(props: SessionContextSettingsProps) {
  return (
    <>
      <CompactionSettings {...liveProps(() => props.compaction ?? {})} />
      <SettingsSection title={t("settings.openchamber.defaults.promptCacheTitle")}>
        {props.isVSCode ? <SessionWarmingCheckbox /> : <SessionWarmingModeField {...liveProps(() => props.warming ?? {})} />}
      </SettingsSection>
    </>
  );
}
