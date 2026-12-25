import type { MobileControlsPanel } from "@/components/chat/mobileControlsUtils";
import type { ModelPickerEntry } from "@/components/model-picker/ModelPickerList";
import type { Agent, PermissionEffect, PermissionRuleset } from "@/lib/opencode/model";
import type { SpaceModelPicker } from "@/lib/spaces/useSpaceModelPicker";
import type { EditPermissionMode } from "@/stores/types/sessionTypes";
import type { BtwSelection } from "@/stores/useBtwStore";
import { selectProvidersForDirectory } from "@/stores/useConfigStore";
import type { ModelMetadata } from "@/types";

import { t } from "../lib/i18n";
import type { IconName } from "./icon";
import type { MetaIcon } from "./model-controls-parts";
import type { ModelPickerListProps } from "./model-picker-list";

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

export const summarizePermission = (agent: Agent, permissionName: string): PermissionSummary => {
  const rules = agent.permissions ?? [];
  if (rules.some((rule) => rule.action === permissionName && rule.resource !== "*")) {
    return { mode: "ask", label: t("chat.modelControls.permissionLabel.custom") };
  }
  const action = resolveWildcardPermissionEffect(rules, permissionName) ?? "ask";
  if (action === "allow") return { mode: "allow", label: t("chat.modelControls.permissionLabel.allow") };
  if (action === "deny") return { mode: "deny", label: t("chat.modelControls.permissionLabel.deny") };
  return { mode: "ask", label: t("chat.modelControls.permissionLabel.ask") };
};

export type ProviderModel = ReturnType<typeof selectProvidersForDirectory>[number]["models"][number];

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

export const READY: ModelControlsReadiness = { isReady: true, isLoaded: true, isUnavailable: false };
export const MODEL_LIST_MAX_HEIGHT = 400;
export const MODEL_MENU_CHROME_HEIGHT = 64;
export const MODEL_LIST_MIN_HEIGHT = 120;

export const NO_ENTRIES: ModelPickerEntry[] = [];
export const NO_HIDDEN: { providerID: string; modelID: string }[] = [];
export const LONG_PRESS_MS = 500;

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
export const capabilityIcons = (metadata?: ModelMetadata): MetaIcon[] =>
  CAPABILITIES.filter((entry) => entry.active(metadata)).map((entry) => ({ key: entry.key, icon: entry.icon, label: entry.label() }));

export const modalityIcons = (metadata: ModelMetadata | undefined, direction: "input" | "output"): MetaIcon[] => {
  const list = direction === "input" ? metadata?.modalities?.input : metadata?.modalities?.output;
  if (!Array.isArray(list) || list.length === 0) return [];
  const result: MetaIcon[] = [];
  for (const modality of new Set(list.map((item) => item.trim().toLowerCase()))) {
    const definition = MODALITIES.get(modality);
    if (definition) result.push({ key: modality, icon: definition.icon, label: definition.label() });
  }
  return result;
};

export const EFFORT_TONE_CLASS = {
  default: "text-muted-foreground",
  info: "text-status-info-text opacity-75",
  warning: "text-status-warning-text opacity-75",
  error: "text-status-error-text opacity-75",
} as const;

/** The sheet content's top padding (8), bottom padding (16) and the picker's search row (41). */
export const MOBILE_PICKER_CHROME = 65;
