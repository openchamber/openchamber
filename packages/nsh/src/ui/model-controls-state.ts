import { computed, effect, keymap, signal } from "nsh";

import { carryColumnLevelToAgent } from "@/components/chat/columnAgentLevel";
import { getCycledPrimaryAgentName, isPrimaryMode, type MobileControlsPanel } from "@/components/chat/mobileControlsUtils";
import type { ModelPickerEntry } from "@/components/model-picker/ModelPickerList";
import { agentLabel } from "@/lib/agentLabel";
import { getModelDisplayName as getSharedModelDisplayName } from "@/lib/modelDisplay";
import { mergeModelMetadataWithLiveModel } from "@/lib/modelMetadata";
import { listModelVariantIds } from "@/lib/modelVariants";
import type { Agent } from "@/lib/opencode/model";
import { AUTO_MODEL_ID, AUTO_PROVIDER_ID, isAutoModel } from "@/lib/routing/autoModel";
import {
  selectConfigAgentsForDirectory,
  selectKnownAgent,
  selectKnownCatalogModel,
  selectProvidersForDirectory,
  useConfigStore,
} from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSelectionStore } from "@/sync/selection-store";

import { reportShortcutCapture } from "../host/focus";
import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { MainCollisionBoundary } from "./dropdown-menu/main-collision-boundary";
import {
  MODEL_LIST_MAX_HEIGHT,
  MODEL_LIST_MIN_HEIGHT,
  MODEL_MENU_CHROME_HEIGHT,
  READY,
  type ModelControlsModelSelectOptions,
  type ModelControlsProps,
  type ProviderModel,
} from "./model-controls-model";
import { createModelControlsFit } from "./model-controls.fit";
import { createOpenWhenReady } from "./open-when-ready";
import { createPopupSide, onPopupClosed } from "./popup-side";

export function createModelControls(props: ModelControlsProps) {
  const selection = computed(() => props.selection);
  const catalogDirectory = () => (selection() ? props.catalogDirectory : undefined);
  const models = () => props.modelsReadiness ?? READY;
  const agentsReady = () => props.agentsReadiness ?? READY;
  const isReady = computed(() => models().isReady);
  const isUnavailable = () => models().isUnavailable;
  const canSelectAgent = () => agentsReady().isReady;
  const readinessLabel = () => (isUnavailable() ? t("common.unavailable") : t("common.loading"));

  const providers = select(useConfigStore, (state) => selectProvidersForDirectory(state, catalogDirectory()));
  const catalogAgents = select(useConfigStore, (state) => selectConfigAgentsForDirectory(state, catalogDirectory()));
  const storeProviderId = select(useConfigStore, (state) => state.currentProviderId);
  const storeModelId = select(useConfigStore, (state) => state.currentModelId);
  const storeVariant = select(useConfigStore, (state) => state.currentVariant);
  const variantSelection = select(useConfigStore, (state) => state.currentVariantSelection);
  const storeAgentName = select(useConfigStore, (state) => state.currentAgentName);
  const defaultsLoaded = select(useConfigStore, (state) => state.settingsDefaultsLoaded);
  const agentsResolved = select(useConfigStore, (state) => state.agentsLoaded);
  const providersResolved = select(useConfigStore, (state) => state.providersLoaded);
  const favoriteAgents = select(useUIStore, (state) => state.favoriteAgents);
  const providerOrder = select(useUIStore, (state) => state.providerOrder);
  const uiIsMobile = select(useUIStore, (state) => state.isMobile);
  const globalSelectorOpen = select(useUIStore, (state) => state.isModelSelectorOpen);

  const currentProviderId = () => (selection() ? selection()?.model?.providerId ?? "" : storeProviderId());
  const currentModelId = () => (selection() ? selection()?.model?.modelId ?? "" : storeModelId());
  const currentVariant = () => {
    if (selection()) return selection()?.variant ?? undefined;
    return variantSelection().override === null ? undefined : variantSelection().override ?? storeVariant();
  };
  const uiAgentName = () => props.currentAgentName ?? (selection() ? selection()?.agent : storeAgentName()) ?? undefined;
  const agents = () => props.agents ?? catalogAgents();
  const primaryAgents = () => agents().filter((agent) => agent.mode === "primary");
  const isMobile = computed(() => (props.isMobile ?? false) || uiIsMobile());
  const isCompact = isMobile;
  const agentOnly = computed(() => props.agentOnly === true);
  const isAutoSelected = computed(() => isAutoModel(currentProviderId(), currentModelId()));
  const modelSelectionReady = () =>
    Boolean(currentModelId()) || (selection() ? isReady() : defaultsLoaded() && providersResolved() && agentsResolved());
  const agentSelectionReady = () => Boolean(uiAgentName()) || (selection() ? canSelectAgent() : defaultsLoaded() && agentsResolved());

  const modelMenuRoom = signal<number | null>(null);
  const modelListMaxHeight = () => {
    const room = modelMenuRoom();
    return room === null ? MODEL_LIST_MAX_HEIGHT : Math.max(MODEL_LIST_MIN_HEIGHT, Math.min(MODEL_LIST_MAX_HEIGHT, room - MODEL_MENU_CHROME_HEIGHT));
  };
  const localSelectorOpen = signal(false);
  const isModelSelectorOpen = () =>
    selection() ? props.modelSelectorOpen ?? localSelectorOpen() : globalSelectorOpen();
  const setModelSelectorOpen = (open: boolean) => {
    if (selection()) {
      if (props.onModelSelectorOpenChange) props.onModelSelectorOpenChange(open);
      else localSelectorOpen.set(open);
      return;
    }
    snapshot(useUIStore).setModelSelectorOpen(open);
  };
  const agentSelectorOpen = signal(false);
  const owner = () => props.sessionId ?? null;
  const changeModelMenu = createOpenWhenReady({ owner, ready: isReady, unavailable: isUnavailable, setOpen: setModelSelectorOpen });
  const changeAgentMenu = createOpenWhenReady({ owner, ready: canSelectAgent, unavailable: () => agentsReady().isUnavailable, setOpen: (open) => agentSelectorOpen.set(open) });
  const modelMenuPlace = createPopupSide(() => isReady() && isModelSelectorOpen(), MainCollisionBoundary(), "top");
  const agentMenuPlace = createPopupSide(() => canSelectAgent() && agentSelectorOpen(), MainCollisionBoundary(), "top");
  const localMobilePanel = signal<MobileControlsPanel>(null);
  const usingExternalMobilePanel = () => props.mobilePanel !== undefined && props.onMobilePanelChange !== undefined;
  const activeMobilePanel = () => (usingExternalMobilePanel() ? props.mobilePanel ?? null : localMobilePanel());
  const setActiveMobilePanel = (panel: MobileControlsPanel) => {
    if (usingExternalMobilePanel()) props.onMobilePanelChange?.(panel);
    else localMobilePanel.set(panel);
  };
  const closeMobilePanel = () => setActiveMobilePanel(null);
  const mobileTooltipOpen = signal<"model" | "agent" | null>(null);
  const mobileModelQuery = signal("");
  const desktopModelQuery = signal("");
  const agentSearchQuery = signal("");
  // The search field owns the keys it handles: the bridge would otherwise fire mod+n
  // (new chat) and mod+p (command palette) before captureKeys sees them, as React's
  // dispatcher does not when the field handles the chord.
  const agentSearchCapture = reportShortcutCapture();
  const mobileDetailsEntry = signal<ModelPickerEntry | null>(null);
  const pendingThinkingVariants = signal(new Map<string, string | undefined>());
  const adjustedThinkingModels = signal(new Set<string>());
  const modelPickerRenderVersion = signal(0);

  effect(() => {
    if (activeMobilePanel() !== "model") mobileModelQuery.set("");
  });
  onPopupClosed(isModelSelectorOpen, (wasOpen) => {
    desktopModelQuery.set("");
    pendingThinkingVariants.set(new Map());
    adjustedThinkingModels.set(new Set());
    if (wasOpen && !isCompact()) props.onFocusInput?.();
  });
  onPopupClosed(agentSelectorOpen, (wasOpen) => {
    agentSearchQuery.set("");
    if (wasOpen && !selection() && !isCompact()) props.onFocusInput?.();
  });

  const { sizeVariant, measure: measureControls, fit } = createModelControlsFit(() => (isMobile() ? "mobile" : props.isVSCodeRuntime ? "vscode" : "default"));
  const buttonHeight = () => (sizeVariant() === "mobile" ? "h-9" : sizeVariant() === "vscode" ? "h-6" : "h-8 max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:min-w-9");
  const controlIconSize = () => (sizeVariant() === "mobile" ? "size-5" : "size-4");
  const providerLogoSize = () => (sizeVariant() === "mobile" ? "size-[21px]" : "size-[1.0625rem]");
  const controlTextSize = () => `${isCompact() ? "text-[12px] leading-[17px]" : "text-[12.5px] leading-[18px]"} max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]`;
  const inlineGapClass = () => (sizeVariant() === "mobile" ? "gap-x-1" : sizeVariant() === "vscode" ? "gap-x-2" : "gap-x-4");

  const currentProvider = () => providers().find((provider) => provider.id === currentProviderId());
  const currentModel = (): ProviderModel | undefined => {
    const list: ProviderModel[] = Array.isArray(currentProvider()?.models) ? currentProvider()?.models ?? [] : [];
    return currentModelId() ? list.find((model) => model.id === currentModelId()) : undefined;
  };
  const modelsMetadata = select(useConfigStore, (state) => state.modelsMetadata);
  const currentMetadata = computed(() => {
    const providerId = currentProviderId();
    const modelId = currentModelId();
    modelsMetadata();
    if (!providerId || !modelId) return undefined;
    const metadata = snapshot(useConfigStore).getModelMetadata(providerId, modelId);
    const model = currentModel();
    return model ? mergeModelMetadataWithLiveModel(providerId, model, metadata) : metadata;
  });
  const variantOptions = (providerId: string, modelId: string): string[] => {
    const provider = providers().find((entry) => entry.id === providerId);
    const model = provider?.models.find((entry) => entry.id === modelId);
    return listModelVariantIds(model?.variants ?? null);
  };
  const displayVariants = () => variantOptions(currentProviderId(), currentModelId());
  const hasVariants = computed(() => displayVariants().length > 0);
  const variantFor = (providerId: string, modelId: string) => {
    if (props.variantForModel) return props.variantForModel(providerId, modelId);
    return providerId === currentProviderId() && modelId === currentModelId() ? currentVariant() : undefined;
  };

  const modelDisplayName = (model: Parameters<typeof getSharedModelDisplayName>[0], fallbackModelId?: string) => getSharedModelDisplayName(model, fallbackModelId, { maxLength: 40 });
  const knownModel = select(useConfigStore, (state) => selectKnownCatalogModel(state, currentProviderId(), currentModelId()));
  const currentModelDisplayName = () => {
    if (!currentModelId()) return t("chat.modelControls.selectModel");
    if (isAutoSelected()) return t("chat.modelControls.autoModel");
    return modelDisplayName(currentModel() ?? knownModel(), currentModelId()) || t("chat.modelControls.selectModel");
  };
  const providerDisplayName = () => currentProvider()?.name || currentProviderId();
  const modelUnavailableText = () => {
    const reason = props.modelUnavailable ?? null;
    if (!reason) return undefined;
    return t(reason === "refused" ? "spaces.modelPicker.modelRefused" : "chat.modelControls.modelUnavailable", { model: currentModelDisplayName() });
  };
  const agentUnavailableText = () => {
    const name = uiAgentName();
    return props.agentUnavailable && name ? t("chat.modelControls.agentUnavailable", { agent: name }) : undefined;
  };
  const currentAgent = () => {
    const name = uiAgentName();
    return name ? agents().find((agent) => agent.name === name) : undefined;
  };
  const knownAgent = select(useConfigStore, (state) => state.agents.length > 0 ? undefined : selectKnownAgent(state, uiAgentName() || state.settingsDefaultAgent || "build"));
  const agentDisplayName = () => {
    const name = uiAgentName();
    if (!name) {
      const shown = primaryAgents().find((agent) => agent.name === "build") ?? primaryAgents()[0] ?? knownAgent();
      return shown ? agentLabel(shown, t) : t("chat.modelControls.selectAgent");
    }
    return agentLabel(currentAgent() ?? knownAgent() ?? { name, displayName: "" }, t);
  };
  const autoEntry = (): ModelPickerEntry | null =>
    props.autoReady
      ? { providerID: AUTO_PROVIDER_ID, modelID: AUTO_MODEL_ID, model: { id: AUTO_MODEL_ID, name: t("chat.modelControls.autoModel") } }
      : null;
  const selectableAgents = () => agents().filter((agent) => isPrimaryMode(agent.mode));
  const isFavoriteAgent = (agent: Agent) => favoriteAgents().includes(agent.name);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  // React's controlled controls (a `selection`, the btw composer's): picks are the controlled
  // session's, in the selection store, never the shown session's config.
  const controlled = () => (selection() ? props.sessionId ?? null : null);
  const selectModel = (providerId: string, modelId: string, options: ModelControlsModelSelectOptions) => {
    if (props.onSelectModel) props.onSelectModel(providerId, modelId, options);
    else if (selection()) {
      const id = controlled();
      const agent = selection()?.agent;
      if (id) {
        const store = useSelectionStore.getState();
        store.saveSessionModelSelection(id, providerId, modelId);
        if (agent) {
          store.saveAgentModelForSession(id, agent, providerId, modelId);
          if (options.applyVariant) store.saveAgentModelVariantForSession(id, agent, providerId, modelId, options.variant);
        }
      }
    } else {
      const state = snapshot(useConfigStore);
      state.setProvider(providerId);
      state.setModel(modelId);
      if (options.applyVariant) state.setCurrentVariant(options.variant);
    }
    if (options.applyVariant) rememberVariant(providerId, modelId, options.variant ?? null);
    const ui = snapshot(useUIStore);
    if (!selection() && !isAutoModel(providerId, modelId)) ui.addRecentModel(providerId, modelId);
    if (!selection()) ui.setLastSelectedModel(providerId, modelId, snapshot(useConfigStore).activeDirectoryKey);
    setModelSelectorOpen(false);
    mobileDetailsEntry.set(null);
    if (isCompact()) closeMobilePanel();
    props.onFocusInput?.();
  };
  const rememberVariant: NonNullable<ModelControlsProps["onRememberVariant"]> = (...pick) => { if (props.rememberVariantPicks !== false) props.onRememberVariant?.(...pick); };
  const selectVariant = (variant: string | undefined) => {
    if (!currentProviderId() || !currentModelId()) return;
    if (props.onSelectVariant) props.onSelectVariant(variant);
    else if (selection()) {
      const id = controlled();
      const agent = selection()?.agent;
      if (id && agent) useSelectionStore.getState().saveAgentModelVariantForSession(id, agent, currentProviderId(), currentModelId(), variant);
    } else snapshot(useConfigStore).setCurrentVariant(variant);
    rememberVariant(currentProviderId(), currentModelId(), variant ?? null);
  };
  const selectAgent = (agentName: string, options?: { closeModelSelector?: boolean }) => {
    if (selection() && !props.sessionId) return;
    if (props.onSelectAgent) props.onSelectAgent(agentName);
    else if (selection()) {
      const id = controlled();
      if (!id) return;
      useSelectionStore.getState().pickSessionAgent(id, agentName);
      const providerId = currentProviderId();
      const modelId = currentModelId();
      if (providerId && modelId) carryColumnLevelToAgent(id, agentName, { providerId, modelId }, selection()?.variant, { fillUnremembered: true });
    } else snapshot(useConfigStore).setAgent(agentName, { pick: true });
    snapshot(useUIStore).addRecentAgent(agentName);
    if (options?.closeModelSelector ?? true) setModelSelectorOpen(false);
    agentSelectorOpen.set(false);
    if (isCompact()) closeMobilePanel();
  };
  const cycleAgent = (direction: 1 | -1) => {
    if (isAutoSelected()) return;
    const next = getCycledPrimaryAgentName(agents(), storeAgentName(), direction, favoriteAgents());
    if (next) selectAgent(next, { closeModelSelector: false });
  };

  const modelPickerLabels = () => ({
    searchPlaceholder: t("chat.modelControls.searchModels"),
    list: t("chat.modelControls.modelListAria"),
    noResults: t("chat.modelControls.noModelsFound"),
    favorites: t("chat.modelControls.favorites"),
    recent: t("chat.modelControls.recent"),
    keyboardHint: t("chat.modelControls.keyboardHintNavigate"),
    favorite: t("chat.modelControls.favoriteAria"),
    unfavorite: t("chat.modelControls.unfavoriteAria"),
    provider: t("chat.modelControls.provider"),
    capabilities: t("chat.modelControls.capabilities"),
    capabilityToolCalling: t("chat.modelControls.capability.toolCalling"),
    capabilityReasoning: t("chat.modelControls.capability.reasoning"),
    input: t("chat.modelControls.input"),
    output: t("chat.modelControls.output"),
    costPerMillion: t("chat.modelControls.costPerMillion"),
  });
  const selectedModel = () =>
    currentProviderId() && currentModelId() ? { providerID: currentProviderId(), modelID: currentModelId() } : null;
  const modelKey = (providerId: string, modelId: string) => `${providerId}:${modelId}`;

  const cycleThinkingVariant = (entry: ModelPickerEntry, direction: 1 | -1, applyIfSelected = false) => {
    const keys = variantOptions(entry.providerID, entry.modelID);
    if (keys.length === 0) return false;
    const key = modelKey(entry.providerID, entry.modelID);
    const active = pendingThinkingVariants().has(key)
      ? pendingThinkingVariants().get(key)
      : variantFor(entry.providerID, entry.modelID) ?? undefined;
    const choices: (string | undefined)[] = [undefined, ...keys];
    const index = Math.max(0, choices.indexOf(active));
    const next = choices[(index + direction + choices.length) % choices.length];
    pendingThinkingVariants.set(new Map(pendingThinkingVariants()).set(key, next));
    adjustedThinkingModels.set(new Set(adjustedThinkingModels()).add(key));
    if (applyIfSelected && entry.providerID === currentProviderId() && entry.modelID === currentModelId()) selectVariant(next);
    else rememberVariant(entry.providerID, entry.modelID, next ?? null);
    modelPickerRenderVersion.set(modelPickerRenderVersion() + 1);
    return true;
  };

  const selectFromPicker = (entry: ModelPickerEntry) => {
    const key = modelKey(entry.providerID, entry.modelID);
    selectModel(entry.providerID, entry.modelID, adjustedThinkingModels().has(key)
      ? { applyVariant: true, variant: pendingThinkingVariants().get(key) }
      : { applyVariant: false });
  };

  effect(() => {
    const keystroke = props.cycleAgentKeystroke ?? "tab";
    if (!keystroke || !isModelSelectorOpen() || isCompact() || selection()) return;
    const forward = () => cycleAgent(1);
    const backward = () => cycleAgent(-1);
    const bindings = keystroke.includes("shift") ? { [keystroke]: forward } : { [keystroke]: forward, [`shift+${keystroke}`]: backward };
    return keymap.bind(bindings, { when: "always", overFocused: true });
  });

  return {
    variantOptions, modelKey, adjustedThinkingModels, pendingThinkingVariants, variantFor, cycleThinkingVariant, modelUnavailableText,
    currentMetadata, part, currentModelDisplayName, providerDisplayName, hasVariants, isAutoSelected, currentVariant,
    agentUnavailableText, currentAgent, controlIconSize, currentProviderId, modelSelectionReady, isUnavailable, controlTextSize, fit,
    readinessLabel, isCompact, providerLogoSize, isMobile, selection, setActiveMobilePanel, isReady, mobileTooltipOpen, buttonHeight,
    isModelSelectorOpen, modelMenuPlace, changeModelMenu, modelMenuRoom, providers, desktopModelQuery, selectFromPicker,
    modelPickerLabels, selectedModel, autoEntry, setModelSelectorOpen, modelPickerRenderVersion, providerOrder, modelListMaxHeight,
    displayVariants, selectVariant, uiAgentName, selectAgent, isFavoriteAgent, agentDisplayName, canSelectAgent, agentSelectionReady,
    agentSearchQuery, selectableAgents, agentSelectorOpen, agentMenuPlace, changeAgentMenu, agentSearchCapture, activeMobilePanel,
    closeMobilePanel, mobileModelQuery, selectModel, mobileDetailsEntry, modelDisplayName, currentModelId, agentOnly, measureControls,
    inlineGapClass, sizeVariant,
  };
}

export type ModelControlsState = ReturnType<typeof createModelControls>;
