import { computed, effect, Image, keymap, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { formatEffortLabel, getCycledPrimaryAgentName, getEffortTone, isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import type { MobileControlsPanel } from "@/components/chat/mobileControlsUtils";
import type { ModelPickerEntry } from "@/components/model-picker/ModelPickerList";
import { reportShortcutCapture } from "../host/focus";
import { agentLabel } from "@/lib/agentLabel";
import { getModelDisplayName as getSharedModelDisplayName } from "@/lib/modelDisplay";
import { mergeModelMetadataWithLiveModel } from "@/lib/modelMetadata";
import { listModelVariantIds } from "@/lib/modelVariants";
import type { Agent, PermissionEffect, PermissionRuleset } from "@/lib/opencode/model";
import { OPENCODE_TOOLS } from "@/lib/opencode/tools";
import { getEditModeColors } from "@/lib/permissions/editModeColors";
import { AUTO_MODEL_ID, AUTO_PROVIDER_ID, isAutoModel } from "@/lib/routing/autoModel";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import type { EditPermissionMode } from "@/stores/types/sessionTypes";
import type { SpaceModelPicker } from "@/lib/spaces/useSpaceModelPicker";
import type { BtwSelection } from "@/stores/useBtwStore";
import { selectConfigAgentsForDirectory, selectKnownAgent, selectKnownCatalogModel, selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSelectionStore } from "@/sync/selection-store";
import { carryColumnLevelToAgent } from "@/components/chat/columnAgentLevel";
import type { ModelMetadata } from "@/types";

import { direction, t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { AgentDescriptionTooltip } from "./agent-description-tooltip";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { ArrowsMerge } from "./arrows-merge";
import { Button } from "./button";
import { cx } from "./class-names";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSearchInput, MainCollisionBoundary } from "./dropdown-menu/dropdown-menu";
import { createPopupSide, onPopupClosed } from "./popup-side";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { icons } from "./icons";
import { Input } from "./input/input";
import { MobileModelButton } from "./mobile-model-button";
import { MobileOverlayPanel, overlayContentMaxHeight } from "./mobile-overlay-panel/mobile-overlay-panel";

/** The sheet content's top padding (8), bottom padding (16) and the picker's search row (41). */
const MOBILE_PICKER_CHROME = 65;
import { MobileSheetRow, MobileSheetSection, PICKER_SECTION_HEADER_CLASS } from "./mobile-sheet-list/mobile-sheet-list";
import { HoverableTooltip } from "./hoverable-tooltip";
import { createModelControlsFit } from "./model-controls.fit";
import { agentSampling, formatCost, formatDate, formatKnowledge, formatTokens } from "./model-controls.format";
import { ModelPickerCardBody, ModelPickerList } from "./model-picker-list";
import type { ModelPickerKeyEvent, ModelPickerListProps } from "./model-picker-list";
import { createOpenWhenReady } from "./open-when-ready";
import { ProviderLogo } from "./provider-logo";
import { Spinner } from "./spinner";
import { ThinkingLevelMenu } from "./thinking-level-menu";
import { Tooltip, TooltipContent } from "./tooltip";

type ProviderModel = ReturnType<typeof selectProvidersForDirectory>[number]["models"][number];

export type ModelControlsReadiness = { isReady: boolean; isLoaded: boolean; isUnavailable: boolean };
export type ModelControlsModelUnavailable = "missing" | "refused" | null;
export type ModelControlsVariantOrigin = "chosen" | "inherited" | "remembered";
export type ModelControlsModelSelectOptions = { applyVariant: boolean; variant?: string; agentName?: string | null };

export type ModelControlsProps = {
  className?: string;
  mobilePanel?: MobileControlsPanel;
  onMobilePanelChange?: (panel: MobileControlsPanel) => void;
  onRunInParallel?: () => void;
  agentOnly?: boolean;
  rememberVariantPicks?: boolean;
  selection?: BtwSelection;
  sessionId?: string | null;
  modelSelectorOpen?: boolean;
  onModelSelectorOpenChange?: (open: boolean) => void;
  catalogDirectory?: string;
  isMobile?: boolean;
  isVSCodeRuntime?: boolean;
  isDesktopShell?: boolean;
  modelsReadiness?: ModelControlsReadiness;
  agentsReadiness?: ModelControlsReadiness;
  agents?: Agent[];
  currentAgentName?: string | null;
  agentUnavailable?: boolean;
  modelUnavailable?: ModelControlsModelUnavailable;
  favoriteModels?: ModelPickerEntry[];
  recentModels?: ModelPickerEntry[];
  hiddenModels?: { providerID: string; modelID: string }[];
  autoReady?: boolean;
  space?: SpaceModelPicker | null;
  connectProvider?: ModelPickerListProps["searchAction"];
  agentColor?: (agentName: string) => string;
  restingAgentColor?: (agentName: string) => string;
  modelShortcut?: string;
  agentShortcut?: string;
  thinkingShortcut?: string;
  cycleAgentKeystroke?: string;
  variantForModel?: (providerId: string, modelId: string) => string | null | undefined;
  variantOrigin?: ModelControlsVariantOrigin;
  onSelectModel?: (providerId: string, modelId: string, options: ModelControlsModelSelectOptions) => void;
  onSelectVariant?: (variant: string | undefined) => void;
  onRememberVariant?: (providerId: string, modelId: string, variant: string | null) => void;
  onSelectAgent?: (agentName: string) => void;
  onFocusInput?: () => void;
  testID?: string;
};

const READY: ModelControlsReadiness = { isReady: true, isLoaded: true, isUnavailable: false };
const MODEL_LIST_MAX_HEIGHT = 400;
const MODEL_MENU_CHROME_HEIGHT = 64;
const MODEL_LIST_MIN_HEIGHT = 120;
const NO_ENTRIES: ModelPickerEntry[] = [];
const NO_HIDDEN: { providerID: string; modelID: string }[] = [];
const LONG_PRESS_MS = 500;

const CAPABILITIES: { key: "tool_call" | "reasoning"; icon: IconName; label: () => string; active: (metadata?: ModelMetadata) => boolean }[] = [
  { key: "tool_call", icon: "tools", label: () => t("chat.modelControls.capability.toolCalling"), active: (metadata) => metadata?.tool_call === true },
  { key: "reasoning", icon: "brain-ai-3", label: () => t("chat.modelControls.capability.reasoning"), active: (metadata) => metadata?.reasoning === true },
];

type ModalityDefinition = { icon: IconName; label: () => string };

const MODALITIES = new Map<string, ModalityDefinition>([
  ["text", { icon: "text", label: () => t("chat.modelControls.modality.text") }],
  ["image", { icon: "file-image", label: () => t("chat.modelControls.modality.image") }],
  ["video", { icon: "file-video", label: () => t("chat.modelControls.modality.video") }],
  ["audio", { icon: "file-music", label: () => t("chat.modelControls.modality.audio") }],
  ["pdf", { icon: "file-pdf", label: () => t("chat.modelControls.modality.pdf") }],
]);

const EFFORT_TONE_CLASS = {
  default: "text-muted-foreground",
  info: "text-status-info-text opacity-75",
  warning: "text-status-warning-text opacity-75",
  error: "text-status-error-text opacity-75",
} as const;

type MetaIcon = { key: string; icon: IconName; label: string };

const capabilityIcons = (metadata?: ModelMetadata): MetaIcon[] =>
  CAPABILITIES.filter((entry) => entry.active(metadata)).map((entry) => ({ key: entry.key, icon: entry.icon, label: entry.label() }));

const modalityIcons = (metadata: ModelMetadata | undefined, direction: "input" | "output"): MetaIcon[] => {
  const list = direction === "input" ? metadata?.modalities?.input : metadata?.modalities?.output;
  if (!Array.isArray(list) || list.length === 0) return [];
  const result: MetaIcon[] = [];
  for (const modality of new Set(list.map((item) => item.trim().toLowerCase()))) {
    const definition = MODALITIES.get(modality);
    if (definition) result.push({ key: modality, icon: definition.icon, label: definition.label() });
  }
  return result;
};

const resolveWildcardPermissionEffect = (rules: PermissionRuleset, action: string): PermissionEffect | undefined => {
  for (let i = rules.length - 1; i >= 0; i -= 1) {
    if (rules[i].action === action && rules[i].resource === "*") return rules[i].effect;
  }
  for (let i = rules.length - 1; i >= 0; i -= 1) {
    if (rules[i].action === "*" && rules[i].resource === "*") return rules[i].effect;
  }
  return undefined;
};

type PermissionSummary = { mode: EditPermissionMode; label: string };

const summarizePermission = (agent: Agent, permissionName: string): PermissionSummary => {
  const rules = agent.permissions ?? [];
  if (rules.some((rule) => rule.action === permissionName && rule.resource !== "*")) {
    return { mode: "ask", label: t("chat.modelControls.permissionLabel.custom") };
  }
  const action = resolveWildcardPermissionEffect(rules, permissionName) ?? "ask";
  if (action === "allow") return { mode: "allow", label: t("chat.modelControls.permissionLabel.allow") };
  if (action === "deny") return { mode: "deny", label: t("chat.modelControls.permissionLabel.deny") };
  return { mode: "ask", label: t("chat.modelControls.permissionLabel.ask") };
};

function IconBadge(props: { icon: IconName; label: string }) {
  return (
    <View role="image" accessibilityLabel={props.label} tooltip={props.label} class="size-5 items-center justify-center rounded-xl bg-muted/60 text-muted-foreground">
      <Icon name={props.icon} class="size-3.5" />
    </View>
  );
}

function EditModeIcon(props: { mode: EditPermissionMode; class?: string }) {
  const colors = () => getEditModeColors(props.mode);
  const tone = () => {
    const text = colors()?.text;
    const token = text ? /^var\(--([\w-]+)\)$/.exec(text)?.[1] : undefined;
    return token ? `text-${token}` : "text-foreground";
  };
  const name = (): IconName =>
    props.mode === "full" ? "pencil-ai" : props.mode === "allow" ? "checkbox-circle" : props.mode === "deny" ? "close-circle" : "question";
  return <Icon name={name()} class={`shrink-0 ${tone()} ${props.class ?? ""}`} />;
}

function ReadinessMark(props: { unavailable: boolean; class: string }) {
  return <>{props.unavailable ? <Icon name="error-warning" class={props.class} /> : <Spinner class={props.class} />}</>;
}

function MetaRow(props: { label: string; value: string; labelClass?: string }) {
  return (
    <View class="flex-row items-center justify-between gap-3">
      <Text class={`text-[12.5px] leading-[18px] font-medium text-muted-foreground ${props.labelClass ?? ""}`}>{props.label}</Text>
      <Text class="text-[12.5px] leading-[18px] font-medium text-foreground">{props.value}</Text>
    </View>
  );
}

function SectionTitle(props: { children: string }) {
  return <Text class="text-[12.5px] leading-[18px] font-semibold uppercase tracking-wide text-muted-foreground">{props.children}</Text>;
}

// `inMenu`: the desktop dropdown item colors every icon without its own text-* class muted, and the star
// icon carries none, so the filled star stays gray there; the mobile sheet row has no such rule.
function AgentFavoriteToggle(props: { favorite: boolean; onToggle: () => void; inMenu?: boolean; class?: string; testID?: string }) {
  const label = () => (props.favorite ? t("chat.modelControls.removeFromFavorites") : t("chat.modelControls.agentFavoriteAdd"));
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      accessibilityState={{ pressed: props.favorite }}
      tooltip={label()}
      onPress={() => props.onToggle()}
      class={cx(
        "size-5 shrink-0 items-center justify-center rounded",
        props.inMenu ? "text-muted-foreground" : cx("hover:text-primary/80", props.favorite ? "text-primary" : "text-muted-foreground"),
        props.class,
      )}
    >
      <Icon name={props.favorite ? "star-fill" : "star"} class="size-3.5" />
    </View>
  );
}

function AgentDetails(props: { agent: Agent; shortcut?: string }) {
  const agent = () => props.agent;
  const temperature = () => agentSampling(agent(), "temperature");
  const topP = () => agentSampling(agent(), "topP");
  const hasModelConfig = () => Boolean(agent().model?.providerID && agent().model?.id);
  const hasSampling = () => temperature() !== undefined || topP() !== undefined;
  const modeLabel = () =>
    agent().mode === "primary"
      ? t("chat.modelControls.modeValue.primary")
      : agent().mode === "subagent"
        ? t("chat.modelControls.modeValue.subagent")
        : agent().mode === "all"
          ? t("chat.modelControls.modeValue.all")
          : t("chat.modelControls.modeValue.none");
  const permission = (labelKey: "chat.modelControls.edit" | "chat.modelControls.bash" | "chat.modelControls.webFetch", name: string) => {
    const summary = summarizePermission(agent(), name);
    return (
      <View class="flex-row items-center gap-3">
        <Text class="w-16 text-[12.5px] leading-[18px] text-muted-foreground">{t(labelKey)}</Text>
        <View class="flex-row items-center gap-1.5">
          <EditModeIcon mode={summary.mode} class="size-3.5" />
          <Text class="w-12 text-[12.5px] leading-[18px] font-medium text-foreground">{summary.label}</Text>
        </View>
      </View>
    );
  };
  return (
    <View class="min-w-[200px] flex-col gap-2.5">
      <View class="flex-col gap-0.5">
        <View class="text-[12px] leading-[17px] font-semibold text-foreground">
          <TooltipLabelWithShortcut label={agentLabel(agent(), t)} shortcut={props.shortcut} />
        </View>
        {agent().description ? <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{agent().description ?? ""}</Text> : null}
      </View>
      <View class="flex-col gap-1">
        <SectionTitle>{t("chat.modelControls.mode")}</SectionTitle>
        <Text class="text-[12.5px] leading-[18px] text-foreground">{modeLabel()}</Text>
      </View>
      {hasModelConfig() || hasSampling() ? (
        <View class="flex-col gap-1">
          <SectionTitle>{t("chat.modelControls.model")}</SectionTitle>
          {hasModelConfig() ? (
            <Text class="text-[12.5px] leading-[18px] text-foreground">{`${agent().model?.providerID ?? ""} / ${agent().model?.id ?? ""}`}</Text>
          ) : (
            <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.modeValue.none")}</Text>
          )}
          {hasSampling() ? (
            <View class="mt-0.5 flex-col gap-0.5">
              {temperature() !== undefined ? <MetaRow label={t("chat.modelControls.temperature")} value={String(temperature())} /> : null}
              {topP() !== undefined ? <MetaRow label={t("chat.modelControls.topP")} value={String(topP())} /> : null}
            </View>
          ) : null}
        </View>
      ) : null}
      <View class="flex-col gap-1">
        <SectionTitle>{t("chat.modelControls.permissions")}</SectionTitle>
        {permission("chat.modelControls.edit", "edit")}
        {permission("chat.modelControls.bash", OPENCODE_TOOLS.shell)}
        {permission("chat.modelControls.webFetch", OPENCODE_TOOLS.webfetch)}
      </View>
      {agent().system && agent().system?.trim() ? (
        <View class="flex-row items-center justify-between gap-3">
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.customPrompt")}</Text>
          <Icon name="checkbox-circle" class="size-4 text-foreground" />
        </View>
      ) : null}
    </View>
  );
}

export function ModelControls(props: ModelControlsProps) {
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
  const controlTextSize = () => (isCompact() ? "text-[12px] leading-[17px]" : "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]");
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

  const thinkingSlot = (entry: ModelPickerEntry, state: { isHighlighted: boolean; isSelected: boolean }): JSX.Element => {
    if (variantOptions(entry.providerID, entry.modelID).length === 0 || (!state.isHighlighted && !state.isSelected)) return null;
    const key = modelKey(entry.providerID, entry.modelID);
    const adjusted = adjustedThinkingModels().has(key);
    const variant = pendingThinkingVariants().has(key) ? pendingThinkingVariants().get(key) : variantFor(entry.providerID, entry.modelID) ?? undefined;
    const label = variant ? formatEffortLabel(variant) : t("chat.modelControls.default");
    return (
      <View
        role="button"
        accessibilityLabel={`${t("chat.modelControls.thinking")}: ${label}`}
        tooltip={t("chat.modelControls.thinking")}
        onPress={() => cycleThinkingVariant(entry, 1, true)}
        class={cx(
          "-mx-1 flex-row rounded px-1 text-[12px] leading-[17px] whitespace-nowrap lowercase transition-colors hover:bg-interactive-hover",
          state.isHighlighted
            ? adjusted ? "text-interactive-selection-foreground" : "text-interactive-selection-foreground/70 hover:text-interactive-selection-foreground"
            : adjusted ? "text-foreground" : "text-muted-foreground hover:text-foreground",
        )}
      >
        {/* React keeps the space after the slash inside the separator ("/ "); the framework trims a
            trailing space in a Text, so the same 3 px comes from padding-end and the chips line up. */}
        <Text accessibilityElementsHidden class="pe-[3px] opacity-60">/</Text>
        <Text>{label}</Text>
      </View>
    );
  };

  const modelTooltip = () => {
    const unavailable = modelUnavailableText();
    if (unavailable) {
      return (
        <View class="min-w-[200px] max-w-[254px] text-[12.5px] leading-[18px] text-foreground">
          <TooltipLabelWithShortcut label={unavailable} shortcut={props.modelShortcut} />
        </View>
      );
    }
    const metadata = currentMetadata();
    if (!metadata) {
      return (
        <View class="min-w-[200px] max-w-[294px] text-[12.5px] leading-[18px] text-muted-foreground">
          <TooltipLabelWithShortcut label={t("chat.modelControls.metadataUnavailable")} shortcut={props.modelShortcut} />
        </View>
      );
    }
    const capabilities = capabilityIcons(metadata);
    const inputs = modalityIcons(metadata, "input");
    const outputs = modalityIcons(metadata, "output");
    return (
      <View testID={part("model-tooltip")} class="min-w-[240px] max-w-[294px] flex-col gap-3">
        <View class="flex-col gap-0.5">
          <View class="text-[12px] leading-[17px] font-semibold text-foreground">
            <TooltipLabelWithShortcut label={metadata.name || currentModelDisplayName()} shortcut={props.modelShortcut} />
          </View>
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{providerDisplayName()}</Text>
          {hasVariants() && !isAutoSelected() ? (
            <View class="text-[12.5px] leading-[18px] text-muted-foreground">
              <TooltipLabelWithShortcut
                label={`${t("chat.modelControls.thinking")}: ${currentVariant() ? formatEffortLabel(currentVariant()) : t("chat.modelControls.default")}`}
                shortcut={props.thinkingShortcut}
              />
            </View>
          ) : null}
        </View>
        <View class="flex-col gap-1.5">
          <SectionTitle>{t("chat.modelControls.capabilities")}</SectionTitle>
          <View class="flex-row flex-wrap items-center gap-1.5">
            {capabilities.length > 0
              ? capabilities.map((icon) => <IconBadge icon={icon.icon} label={icon.label} />)
              : <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.modeValue.none")}</Text>}
          </View>
        </View>
        <View class="flex-col gap-1.5">
          <SectionTitle>{t("chat.modelControls.modalities")}</SectionTitle>
          {(["input", "output"] as const).map((direction) => {
            const icons = direction === "input" ? inputs : outputs;
            return (
              <View class="flex-row items-center justify-between gap-3">
                <Text class="text-[12.5px] leading-[18px] font-medium text-muted-foreground">{t(direction === "input" ? "chat.modelControls.input" : "chat.modelControls.output")}</Text>
                <View class="flex-row items-center gap-1.5">
                  {icons.length > 0
                    ? icons.map((icon) => <IconBadge icon={icon.icon} label={`${icon.label} ${direction}`} />)
                    : <Text class="text-[12.5px] leading-[18px] text-muted-foreground">-</Text>}
                </View>
              </View>
            );
          })}
        </View>
        <View class="flex-col gap-1.5">
          <SectionTitle>{t("chat.modelControls.costPerMillion")}</SectionTitle>
          <MetaRow label="Input" value={formatCost(metadata.cost?.input)} />
          <MetaRow label="Output" value={formatCost(metadata.cost?.output)} />
          <MetaRow label="Cache read" value={formatCost(metadata.cost?.cache_read)} />
          <MetaRow label="Cache write" value={formatCost(metadata.cost?.cache_write)} />
        </View>
        <View class="flex-col gap-1.5">
          <SectionTitle>{t("chat.modelControls.limits")}</SectionTitle>
          <MetaRow label="Context" value={formatTokens(metadata.limit?.context)} />
          <MetaRow label="Output" value={formatTokens(metadata.limit?.output)} />
        </View>
        <View class="flex-col gap-1.5">
          <SectionTitle>{t("chat.modelControls.metadata")}</SectionTitle>
          <MetaRow label={t("chat.modelControls.knowledge")} value={formatKnowledge(metadata.knowledge)} />
          <MetaRow label={t("chat.modelControls.release")} value={formatDate(metadata.release_date)} />
        </View>
      </View>
    );
  };

  const agentTooltip = () => {
    const unavailable = agentUnavailableText();
    if (unavailable) {
      return (
        <View class="min-w-[200px] max-w-[254px] text-[12.5px] leading-[18px] text-foreground">
          <TooltipLabelWithShortcut label={unavailable} shortcut={props.agentShortcut} />
        </View>
      );
    }
    const agent = currentAgent();
    if (!agent) {
      return (
        <View class="min-w-[200px] max-w-[294px] text-[12.5px] leading-[18px] text-muted-foreground">
          <TooltipLabelWithShortcut label={t("chat.modelControls.noAgentSelected")} shortcut={props.agentShortcut} />
        </View>
      );
    }
    return <View class="max-w-[254px]"><AgentDetails agent={agent} shortcut={props.agentShortcut} /></View>;
  };

  const modelMark = (logoSize: string) => {
    if (isAutoSelected()) return <Icon name="openchamber" class={`${controlIconSize()} shrink-0`} />;
    if (props.modelUnavailable) return <Icon name="error-warning" class={`${controlIconSize()} shrink-0 text-status-warning`} />;
    if (currentProviderId()) return <ProviderLogo providerId={currentProviderId()} class={`${logoSize} shrink-0`} />;
    return <Icon name="pencil-ai" class={`${controlIconSize()} text-muted-foreground`} />;
  };

  const modelTriggerContent = () => (
    <>
      {!modelSelectionReady() ? (
        <>
          <ReadinessMark unavailable={isUnavailable()} class={`${controlIconSize()} shrink-0 text-muted-foreground`} />
          <Text class={cx(controlTextSize(), "min-w-0 whitespace-nowrap font-medium text-muted-foreground", !fit().modelLabel && "hidden")}>{readinessLabel()}</Text>
        </>
      ) : (
        <>
          {modelMark(isCompact() ? controlIconSize() : providerLogoSize())}
          <Text
            testID={part("model-label")}
            class={cx(
              controlTextSize(),
              "min-w-0 shrink truncate whitespace-nowrap font-medium",
              isCompact() ? (isMobile() ? "max-w-[120px]" : "max-w-[220px]") : "max-w-[260px] text-foreground", !fit().modelLabel && "hidden",
            )}
          >
            {currentModelDisplayName()}
          </Text>
        </>
      )}
    </>
  );

  const modelSelector = () => {
    if (isCompact() && selection()) {
      return <MobileModelButton model={selection()?.model} onOpenModel={() => setActiveMobilePanel("model")} className="min-w-0" />;
    }
    if (isCompact()) {
      return (
        <View
          testID={part("model-trigger")}
          role="button"
          accessibilityLabel={modelUnavailableText() ?? currentModelDisplayName()}
          disabled={!isReady()}
          onPress={isReady() ? () => setActiveMobilePanel("model") : undefined}
          delayLongPress={LONG_PRESS_MS}
          onLongPress={isReady() ? () => mobileTooltipOpen.set("model") : undefined}
          class={cx("min-w-0 flex-row items-center gap-1.5", isReady() ? "hover:opacity-70" : "opacity-60", buttonHeight())}
        >
          {modelTriggerContent()}
        </View>
      );
    }
    return (
      <HoverableTooltip testID={part("model-card")} delay={600} content={modelTooltip} triggerClass="min-w-0 shrink">
        <DropdownMenu
          testID={part("model-menu")}
          open={isReady() && isModelSelectorOpen() && modelMenuPlace.ready()}
          onOpenChange={changeModelMenu}
          side={modelMenuPlace.side()}
          align="end"
          alignOffset={-40}
          constrainToMain
          collisionSide="none"
          onPosition={({ available }) => modelMenuRoom.set(available.height)}
          contentClass="w-[424px] max-w-[calc(100vw-2rem)] flex-col p-0"
          trigger={
            <View
              ref={modelMenuPlace.ref}
              testID={part("model-trigger")}
              role="button"
              accessibilityLabel={modelUnavailableText() ?? currentModelDisplayName()}
              accessibilityState={{ expanded: isModelSelectorOpen() }}
              class={cx("min-w-0 flex-row items-center gap-1.5 overflow-hidden hover:opacity-70", buttonHeight())}
            >
              {modelTriggerContent()}
            </View>
          }
        >
          <ModelPickerList
            testID={part("model-picker")}
            clipCorners
            overlayScrollbar
            providers={providers()}
            favoriteModels={props.favoriteModels ?? NO_ENTRIES}
            recentModels={props.recentModels ?? NO_ENTRIES}
            space={props.space ?? null}
            searchQuery={desktopModelQuery()}
            onSearchQueryChange={(query: string) => desktopModelQuery.set(query)}
            onSelect={selectFromPicker}
            labels={modelPickerLabels()}
            selectedModel={selectedModel()}
            leadingEntry={autoEntry()}
            sectionRail
            stickyHeaders={false}
            searchAction={selection() ? null : props.connectProvider ?? null}
            leadingAction={props.onRunInParallel ? {
              label: t("chat.modelControls.runInParallel"),
              icon: <ArrowsMerge class="size-3.5 shrink-0" />,
              onSelect: () => {
                setModelSelectorOpen(false);
                props.onRunInParallel?.();
              },
            } : null}
            hiddenModels={props.hiddenModels ?? NO_HIDDEN}
            onVariantKey={(event: ModelPickerKeyEvent, entry: ModelPickerEntry) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return false;
              const forwardKey = direction() === "rtl" ? "ArrowLeft" : "ArrowRight";
              if (!cycleThinkingVariant(entry, event.key === forwardKey ? 1 : -1)) return false;
              event.preventDefault();
              event.stopPropagation();
              return true;
            }}
            isFavorite={(entry: ModelPickerEntry) => snapshot(useUIStore).isFavoriteModel(entry.providerID, entry.modelID)}
            onToggleFavorite={(entry: ModelPickerEntry) => snapshot(useUIStore).toggleFavoriteModel(entry.providerID, entry.modelID)}
            renderRowEnd={thinkingSlot}
            renderVersion={modelPickerRenderVersion()}
            onReorderFavorite={(active: ModelPickerEntry, over: ModelPickerEntry) =>
              snapshot(useUIStore).reorderFavoriteModel(active.providerID, active.modelID, over.providerID, over.modelID)}
            providerOrder={providerOrder()}
            onReorderProvider={(order: string[]) => snapshot(useUIStore).setProviderOrder(order)}
            reorderProviderTitle={t("chat.modelControls.reorderProviderTitle")}
            footerContent={(active: ModelPickerEntry | undefined) => (
              <View class="flex-row items-center gap-x-4 overflow-hidden whitespace-nowrap">
                <Text>{t("chat.modelControls.keyboardHintNavigate")}</Text>
                {props.agentShortcut ? <Text>{t("chat.modelControls.keyboardHintSwitchAgent", { shortcut: props.agentShortcut })}</Text> : null}
                {active && variantOptions(active.providerID, active.modelID).length > 0 ? <Text>{t("chat.modelControls.keyboardHintThinking")}</Text> : null}
              </View>
            )}
            maxHeightClassName="max-h-[400px] flex-1"
            maxHeightStyle={{ maxHeight: modelListMaxHeight() }}
            tooltipsEnabled={isModelSelectorOpen()}
            onEscape={() => setModelSelectorOpen(false)}
          />
        </DropdownMenu>
      </HoverableTooltip>
    );
  };

  const variantTooltipText = () => {
    const label = currentVariant() ? formatEffortLabel(currentVariant()) : t("chat.modelControls.default");
    const origin = selection() ? "chosen" : props.variantOrigin ?? "chosen";
    if (origin === "remembered") return t("chat.modelControls.rememberedVariantTooltip", { variant: label });
    if (origin === "inherited") return t("chat.modelControls.inheritedVariantTooltip", { variant: label });
    return `${t("chat.modelControls.thinking")}: ${label}`;
  };

  const variantTriggerContent = () => {
    const grey = getEffortTone(currentVariant()) === "default";
    return (
      <>
        <Icon name="brain-ai-3" class={cx(controlIconSize(), "shrink-0 text-muted-foreground group-hover:text-foreground", !fit().variantIcon && "hidden")} />
        <Text accessibilityElementsHidden class={cx(controlTextSize(), "text-muted-foreground/60", !fit().variantLabel && "hidden")}>/</Text>
        <Text
          testID={part("variant-label")}
          class={cx(
            controlTextSize(),
            "min-w-0 truncate font-medium lowercase",
            EFFORT_TONE_CLASS[getEffortTone(currentVariant())],
            grey ? "group-hover:text-foreground" : "group-hover:opacity-100",
            isMobile() ? "max-w-[60px]" : "max-w-[120px]", !fit().variantLabel && "hidden",
          )}
        >
          {currentVariant() ? formatEffortLabel(currentVariant()) : t("chat.modelControls.default")}
        </Text>
      </>
    );
  };

  const variantSelector = () => {
    if (!isReady() || !hasVariants() || isAutoSelected()) return null;
    if (!isCompact()) {
      return (
        <ThinkingLevelMenu
          variants={displayVariants()}
          value={currentVariant()}
          onSelect={selectVariant}
          triggerIsButton={false}
          contentProps={{ side: "top", align: "end", alignOffset: -40 }}
          tooltip={<TooltipLabelWithShortcut label={variantTooltipText()} shortcut={props.thinkingShortcut} />}
          trigger={
            <View
              testID={part("variant-trigger")}
              role="button"
              accessibilityLabel={variantTooltipText()}
              class={cx("group shrink-0 flex-row items-center gap-1 overflow-hidden", buttonHeight(), !fit().variantTrigger && "hidden")}
            >
              {variantTriggerContent()}
            </View>
          }
          keyHints={{ shortcut: props.thinkingShortcut }}
        />
      );
    }
    return (
      <View
        testID={part("variant-trigger")}
        role="button"
        accessibilityLabel={variantTooltipText()}
        focusable={false}
        onPress={() => setActiveMobilePanel("variant")}
        class={`group -my-[5px] shrink-0 flex-row items-center gap-1 px-1.5 ${buttonHeight()}`}
      >
        {variantTriggerContent()}
      </View>
    );
  };

  const agentMark = () => {
    if (props.agentUnavailable) return <Icon name="error-warning" class={`${controlIconSize()} shrink-0 text-status-warning`} />;
    const name = uiAgentName();
    const color = name ? props.restingAgentColor?.(name) : undefined;
    return (
      <Image
        src={icons["ai-agent"]}
        accessibilityElementsHidden
        class={cx(controlIconSize(), "shrink-0 tint-current", !name && "text-muted-foreground")}
        style={color ? { tintColor: color } : undefined}
      />
    );
  };

  let firstAgentItem: ViewRef | null = null;
  const rememberFirstAgent = (node: ViewRef) => {
    firstAgentItem = node;
  };
  const focusFirstAgent = () => {
    firstAgentItem?.focus();
  };
  const agentMenuItem = (agent: Agent, first = false) => (
    <AgentDescriptionTooltip description={agent.description}>
      <DropdownMenuItem testID={part(`agent-${agent.name}`)} accessibilityLabel={agentLabel(agent, t)} class="text-[12.5px] leading-[18px]" itemRef={first ? rememberFirstAgent : undefined} onSelect={() => selectAgent(agent.name)}>
        <View class="w-full flex-row items-center gap-1.5">
          {(() => {
            const color = props.agentColor?.(agent.name);
            const token = color ? /^var\(--([\w-]+)\)$/.exec(color)?.[1] : undefined;
            return <View class={cx("size-1 rounded-full", token && `bg-${token}`)} style={color && !token ? { backgroundColor: color } : undefined} />;
          })()}
          <Text class="min-w-0 truncate font-medium">{agentLabel(agent, t)}</Text>
          <View class="ms-auto shrink-0 flex-row items-center gap-1.5">
            {agent.name === uiAgentName() ? <Icon name="check" class="size-4" /> : null}
            <AgentFavoriteToggle
              testID={part(`agent-${agent.name}-favorite`)}
              inMenu
              favorite={isFavoriteAgent(agent)}
              onToggle={() => snapshot(useUIStore).toggleFavoriteAgent(agent.name)}
            />
          </View>
        </View>
      </DropdownMenuItem>
    </AgentDescriptionTooltip>
  );

  const agentSelector = () => {
    if (isCompact()) {
      const name = uiAgentName();
      const color = !props.agentUnavailable && name ? props.restingAgentColor?.(name) : undefined;
      return (
        <View
          testID={part("agent-trigger")}
          role="button"
          accessibilityLabel={agentUnavailableText() ?? agentDisplayName()}
          disabled={!canSelectAgent()}
          onPress={canSelectAgent() ? () => setActiveMobilePanel("agent") : undefined}
          delayLongPress={LONG_PRESS_MS}
          onLongPress={canSelectAgent() ? () => mobileTooltipOpen.set("agent") : undefined}
          class={cx("-my-[5px] min-w-0 shrink-0 flex-row items-center gap-1.5 transition-colors", buttonHeight(), canSelectAgent() ? "hover:opacity-70" : "opacity-60")}
        >
          {!agentSelectionReady() ? (
            <>
              <ReadinessMark unavailable={isUnavailable()} class={`${controlIconSize()} shrink-0 text-muted-foreground`} />
              <Text class={`${controlTextSize()} min-w-0 truncate font-medium text-muted-foreground`}>{readinessLabel()}</Text>
            </>
          ) : (
            <>
              {props.agentUnavailable ? agentMark() : null}
              <Text
                testID={part("agent-label")}
                class={cx(controlTextSize(), "min-w-0 truncate font-medium", (props.agentUnavailable || !name) && "text-foreground")}
                style={color ? { color } : undefined}
              >
                {agentDisplayName()}
              </Text>
            </>
          )}
        </View>
      );
    }
    const query = () => agentSearchQuery().trim();
    const sorted = () => {
      const list = [...selectableAgents()].sort((a, b) => a.name.localeCompare(b.name));
      return rankByQuery(list, agentSearchQuery(), (agent) => [agent.name, agentLabel(agent, t), agent.displayName, agent.description]);
    };
    const favoriteRows = () => (query() ? [] : selectableAgents().filter(isFavoriteAgent));
    const otherRows = () => (favoriteRows().length > 0 ? sorted().filter((agent) => !isFavoriteAgent(agent)) : sorted());
    return (
      <View class="shrink-0 flex-row items-center gap-2">
        <HoverableTooltip testID={part("agent-card")} delay={600} content={agentTooltip}>
          <DropdownMenu
            testID={part("agent-menu")}
            open={canSelectAgent() && agentSelectorOpen() && agentMenuPlace.ready()}
            onOpenChange={changeAgentMenu}
            side={agentMenuPlace.side()}
            align="end"
            alignOffset={-40}
            constrainToMain
            collisionSide="none"
            contentClass="w-[280px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden p-0"
            trigger={
              <View
                ref={agentMenuPlace.ref}
                testID={part("agent-trigger")}
                role="button"
                accessibilityLabel={agentUnavailableText() ?? agentDisplayName()}
                accessibilityState={{ expanded: agentSelectorOpen() }}
                class={cx("min-w-0 flex-row items-center gap-1.5 overflow-hidden hover:opacity-70", buttonHeight())}
              >
                {!agentSelectionReady() ? (
                  <>
                    <ReadinessMark unavailable={isUnavailable()} class={`${controlIconSize()} shrink-0 text-muted-foreground`} />
                    <Text class={cx(controlTextSize(), "min-w-0 truncate font-medium text-muted-foreground", !fit().agentLabel && "hidden")}>{readinessLabel()}</Text>
                  </>
                ) : (
                  <>
                    {agentMark()}
                    <Text
                      testID={part("agent-label")}
                      class={cx(controlTextSize(), "min-w-0 truncate font-medium text-foreground", props.isDesktopShell && "max-w-[220px]", !fit().agentLabel && "hidden")}
                    >
                      {agentDisplayName()}
                    </Text>
                  </>
                )}
              </View>
            }
          >
            <View class="border-b border-oc-edge-muted px-2 py-1">
              <View class="relative flex-row items-center">
                <Icon name="search" class="absolute start-2.5 size-3.5 text-muted-foreground" />
                <DropdownMenuSearchInput
                  testID={part("agent-search")}
                  bare
                  size="compact"
                  autoFocus
                  value={agentSearchQuery()}
                  onChange={(next) => agentSearchQuery.set(next)}
                  captureKeys={["down", "ctrl+n"]}
                  onFocus={agentSearchCapture.onFocus}
                  onBlur={agentSearchCapture.onBlur}
                  onKeyDown={({ key, modifiers }) => {
                    if (key === "ArrowDown" || (key === "n" && modifiers.control && !modifiers.alt && !modifiers.platform && !modifiers.shift)) focusFirstAgent();
                  }}
                  onSubmit={() => {
                    const top = favoriteRows()[0] ?? otherRows()[0];
                    if (top) selectAgent(top.name);
                  }}
                  placeholder={t("chat.modelControls.searchAgents")}
                  label={t("chat.modelControls.searchAgents")}
                  class={props.isMobile ? "rounded-none ps-8 pe-0" : "rounded-none px-0"}
                  inputClass={props.isMobile ? "text-[12.5px]" : "h-7 ps-8 pe-0 text-[12.5px]"}
                />
              </View>
            </View>
            <View class="max-h-[400px] flex-1 py-1 ps-1 pe-2.5">
              {sorted().length === 0 ? (
                <Text class="px-2 py-4 text-center text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.noAgentsFound")}</Text>
              ) : favoriteRows().length > 0 ? (
                <>
                  <View role="group" accessibilityLabel={t("chat.modelControls.favorites")}>
                    <View class={PICKER_SECTION_HEADER_CLASS}>
                      <Text class="min-w-0 truncate">{t("chat.modelControls.favorites")}</Text>
                      {props.agentShortcut ? (
                        <Text class="ms-auto shrink-0 font-normal normal-case tracking-normal">
                          {t("chat.modelControls.favoriteAgentsCycleHint", { shortcut: props.agentShortcut })}
                        </Text>
                      ) : null}
                    </View>
                    {favoriteRows().map((agent, index) => agentMenuItem(agent, index === 0))}
                  </View>
                  {otherRows().length > 0 ? (
                    <>
                      <View class="my-1 h-px bg-oc-edge-muted" />
                      <View role="group" accessibilityLabel={t("chat.modelControls.agentsSection")}>
                        <View class={PICKER_SECTION_HEADER_CLASS}>
                          <Text>{t("chat.modelControls.agentsSection")}</Text>
                        </View>
                        {otherRows().map((agent) => agentMenuItem(agent))}
                      </View>
                    </>
                  ) : null}
                </>
              ) : (
                sorted().map((agent, index) => agentMenuItem(agent, index === 0))
              )}
            </View>
          </DropdownMenu>
        </HoverableTooltip>
      </View>
    );
  };

  const mobileModelPanel = () =>
    isCompact() ? (
      <MobileOverlayPanel open={activeMobilePanel() === "model"} onClose={closeMobilePanel} title={t("chat.modelControls.selectModel")} scrollContent={false}>
        <ModelPickerList
          providers={providers()}
          providerOrder={providerOrder()}
          favoriteModels={props.favoriteModels ?? NO_ENTRIES}
          recentModels={props.recentModels ?? NO_ENTRIES}
          hiddenModels={props.hiddenModels ?? NO_HIDDEN}
          space={props.space ?? null}
          searchQuery={mobileModelQuery()}
          onSearchQueryChange={(query: string) => mobileModelQuery.set(query)}
          onSelect={(entry: ModelPickerEntry) => selectModel(entry.providerID, entry.modelID, { applyVariant: false })}
          labels={modelPickerLabels()}
          selectedModel={selectedModel()}
          leadingEntry={autoEntry()}
          searchAction={selection() ? null : props.connectProvider ? { ...props.connectProvider, iconOnly: true } : null}
          isFavorite={(entry: ModelPickerEntry) => snapshot(useUIStore).isFavoriteModel(entry.providerID, entry.modelID)}
          onToggleFavorite={(entry: ModelPickerEntry) => snapshot(useUIStore).toggleFavoriteModel(entry.providerID, entry.modelID)}
          onEntryDetails={(entry: ModelPickerEntry) => mobileDetailsEntry.set(entry)}
          providersStartCollapsed
          sheetCaptions
          autoFocus={false}
          tooltipsEnabled={false}
          maxHeightClassName="min-h-0 flex-1"
          // React's list fills the sheet's content (`flex-1` under `max-h-[min(70vh,520px)]`); the native
          // list takes a height, so it gets what the panel leaves after the content's 8 + 16 padding and the search row.
          maxHeightStyle={{ maxHeight: Math.max(0, overlayContentMaxHeight() - MOBILE_PICKER_CHROME) }}
          showKeyboardHints={false}
          onEscape={() => {
            if (mobileDetailsEntry()) mobileDetailsEntry.set(null);
            else closeMobilePanel();
          }}
        />
      </MobileOverlayPanel>
    ) : null;

  const mobileModelDetails = () => {
    const entry = mobileDetailsEntry();
    if (!isCompact() || !entry) return null;
    const auto = isAutoModel(entry.providerID, entry.modelID);
    const favorite = snapshot(useUIStore).isFavoriteModel(entry.providerID, entry.modelID);
    const metadata = mergeModelMetadataWithLiveModel(entry.providerID, entry.model, snapshot(useConfigStore).getModelMetadata(entry.providerID, entry.modelID));
    const providerName = auto ? null : providers().find((provider) => provider.id === entry.providerID)?.name || entry.providerID;
    return (
      <MobileOverlayPanel
        open
        onClose={() => mobileDetailsEntry.set(null)}
        title={modelDisplayName(entry.model)}
        footer={
          <View class="flex-col gap-2">
            <Button size="lg" class="w-full" label={t("chat.modelControls.useModel")} onPress={() => selectModel(entry.providerID, entry.modelID, { applyVariant: false })} />
            {!auto ? (
              <Button variant="outline" size="lg" class="w-full gap-1.5" onPress={() => snapshot(useUIStore).toggleFavoriteModel(entry.providerID, entry.modelID)}>
                <Icon name={favorite ? "star-fill" : "star"} class={cx("size-4", favorite && "text-primary")} />
                <Text>{favorite ? t("chat.modelControls.removeFromFavorites") : t("chat.modelControls.addToFavorites")}</Text>
              </Button>
            ) : null}
          </View>
        }
      >
        <View class="px-1 py-1">
          <ModelPickerCardBody metadata={metadata} providerName={providerName} labels={modelPickerLabels()} />
        </View>
      </MobileOverlayPanel>
    );
  };

  const mobileVariantPanel = () => {
    if (!isCompact() || !currentProviderId() || !currentModelId()) return null;
    const variants = variantOptions(currentProviderId(), currentModelId());
    if (variants.length === 0) return null;
    const chosen = variantFor(currentProviderId(), currentModelId());
    const choose = (variant: string | undefined) => {
      selectModel(currentProviderId(), currentModelId(), { applyVariant: true, variant });
    };
    return (
      <MobileOverlayPanel open={activeMobilePanel() === "variant"} onClose={closeMobilePanel} title={t("chat.modelControls.thinking")}>
        <MobileSheetRow testID={part("variant-default")} selected={!chosen} onPress={() => choose(undefined)} label={t("chat.modelControls.default")} />
        {variants.map((variant) => (
          <MobileSheetRow testID={part(`variant-${variant}`)} selected={chosen === variant} onPress={() => choose(variant)} label={formatEffortLabel(variant)} />
        ))}
      </MobileOverlayPanel>
    );
  };

  const mobileAgentPanel = () => {
    if (!isCompact()) return null;
    const favorites = selectableAgents().filter(isFavoriteAgent);
    const others = selectableAgents().filter((agent) => !isFavoriteAgent(agent)).sort((a, b) => a.name.localeCompare(b.name));
    const row = (agent: Agent) => (
      <MobileSheetRow
        testID={part(`agent-${agent.name}`)}
        selected={agent.name === uiAgentName()}
        leading={<View class="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: props.agentColor?.(agent.name) }} />}
        action={
          <AgentFavoriteToggle
            class="size-7 pointer-coarse:size-9"
            favorite={isFavoriteAgent(agent)}
            onToggle={() => snapshot(useUIStore).toggleFavoriteAgent(agent.name)}
          />
        }
        onPress={() => selectAgent(agent.name)}
        label={agentLabel(agent, t)}
      />
    );
    return (
      <MobileOverlayPanel open={activeMobilePanel() === "agent"} onClose={closeMobilePanel} title={t("chat.modelControls.selectAgent")} contentMaxHeight={420}>
        {favorites.length > 0 ? (
          <>
            <MobileSheetSection title={t("chat.modelControls.favorites")} hint={t("chat.modelControls.favoriteAgentsTapHint")}>
              {favorites.map(row)}
            </MobileSheetSection>
            {others.length > 0 ? <MobileSheetSection title={t("chat.modelControls.agentsSection")}>{others.map(row)}</MobileSheetSection> : null}
          </>
        ) : (
          others.map(row)
        )}
      </MobileOverlayPanel>
    );
  };

  const tile = (title: string, body: JSX.Element) => (
    <View class="rounded-lg bg-surface-elevated px-3 py-2">
      <Text class="mb-1 text-[12px] leading-[17px] text-muted-foreground">{title}</Text>
      {body}
    </View>
  );

  const mobileModelTooltip = () => {
    if (!isCompact() || mobileTooltipOpen() !== "model") return null;
    const metadata = currentMetadata();
    const capabilities = capabilityIcons(metadata);
    const inputs = modalityIcons(metadata, "input");
    const outputs = modalityIcons(metadata, "output");
    return (
      <MobileOverlayPanel open onClose={() => mobileTooltipOpen.set(null)} title={metadata?.name || currentModelDisplayName()}>
        <View class="flex-col gap-1.5">
          {tile(t("chat.modelControls.provider"), <Text class="text-[12.5px] leading-[18px] font-medium text-foreground">{providerDisplayName()}</Text>)}
          {capabilities.length > 0
            ? tile(t("chat.modelControls.capabilities"), (
              <View class="flex-row flex-wrap gap-1.5">
                {capabilities.map((icon) => (
                  <View class="flex-row items-center gap-1.5">
                    <IconBadge icon={icon.icon} label={icon.label} />
                    <Text class="text-[12.5px] leading-[18px] text-foreground">{icon.label}</Text>
                  </View>
                ))}
              </View>
            ))
            : null}
          {inputs.length > 0 || outputs.length > 0
            ? tile(t("chat.modelControls.modalities"), (
              <View class="flex-col gap-1">
                {inputs.length > 0 ? (
                  <View class="flex-row items-center gap-2">
                    <Text class="w-12 text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.input")}</Text>
                    <View class="flex-row gap-1">{inputs.map((icon) => <IconBadge icon={icon.icon} label={`${icon.label} input`} />)}</View>
                  </View>
                ) : null}
                {outputs.length > 0 ? (
                  <View class="flex-row items-center gap-2">
                    <Text class="w-12 text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.output")}</Text>
                    <View class="flex-row gap-1">{outputs.map((icon) => <IconBadge icon={icon.icon} label={`${icon.label} output`} />)}</View>
                  </View>
                ) : null}
              </View>
            ))
            : null}
          {tile(t("chat.modelControls.limits"), (
            <View class="flex-col gap-0.5">
              <MetaRow label={t("chat.modelControls.context")} value={formatTokens(metadata?.limit?.context)} />
              <MetaRow label={t("chat.modelControls.output")} value={formatTokens(metadata?.limit?.output)} />
            </View>
          ))}
          {tile(t("chat.modelControls.metadata"), (
            <View class="flex-col gap-0.5">
              <MetaRow label={t("chat.modelControls.knowledge")} value={formatKnowledge(metadata?.knowledge)} />
              <MetaRow label={t("chat.modelControls.release")} value={formatDate(metadata?.release_date)} />
            </View>
          ))}
        </View>
      </MobileOverlayPanel>
    );
  };

  const mobileAgentTooltip = () => {
    const agent = currentAgent();
    if (!isCompact() || mobileTooltipOpen() !== "agent" || !agent) return null;
    return (
      <MobileOverlayPanel open onClose={() => mobileTooltipOpen.set(null)} title={agentLabel(agent, t)}>
        <AgentDetails agent={agent} />
      </MobileOverlayPanel>
    );
  };

  const inlineClass = () => cx("min-w-0 flex-row items-center", isMobile() && "w-full", props.className);

  return (
    <>
      {agentOnly() ? (
        <View testID={props.testID} class={cx(inlineClass(), "justify-end")} onLayout={({ bounds }) => measureControls(bounds.size.width)}>{agentSelector()}</View>
      ) : (
        <>
          <View testID={props.testID} class={inlineClass()} onLayout={({ bounds }) => measureControls(bounds.size.width)}>
            <View
              class={cx(
                "min-w-0 flex-1 flex-row items-center",
                isMobile() && Boolean(selection()) ? "justify-between" : "justify-end",
                fit().collapsedRow ? "gap-x-3" : inlineGapClass(),
                sizeVariant() === "default" && (fit().collapsedRow ? "pe-1" : "pe-3"),
              )}
            >
              <View class={cx("min-w-0 shrink flex-row items-center", isMobile() ? "gap-x-0.5" : sizeVariant() === "vscode" ? "gap-x-2" : "gap-x-1.5")}>
                {modelSelector()}
                {variantSelector()}
              </View>
              {!isAutoSelected() ? agentSelector() : null}
            </View>
          </View>
          {mobileModelPanel()}
          {mobileModelDetails()}
          {mobileVariantPanel()}
          {!isAutoSelected() ? mobileAgentPanel() : null}
          {mobileModelTooltip()}
          {!isAutoSelected() ? mobileAgentTooltip() : null}
        </>
      )}
    </>
  );
}
