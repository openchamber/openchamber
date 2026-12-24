import { colorScheme, computed } from "nsh";
import { useContext } from "react";

import { useConnectProviderAction } from "@/components/chat/useConnectProviderAction";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { isAgentMissingForDirectory } from "@/components/chat/agentAvailability";
import { useAgentColors } from "@/hooks/useAgentColors";
import { useModelLists } from "@/hooks/useModelLists";
import { useOpenCodeReadiness } from "@/hooks/useOpenCodeReadiness";
import { useProviderModelVisibility } from "@/hooks/useProviderModelVisibility";
import { effortMemoryKey, rememberEffort, resolveEffortForModelSelection } from "@/lib/modelEfforts";
import { listModelVariantIds } from "@/lib/modelVariants";
import { formatShortcutForDisplay } from "@/lib/shortcuts/bindings";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { useActiveSpaceTarget } from "@/lib/spaces/space-model-offer";
import { useSpaceModelPicker } from "@/lib/spaces/useSpaceModelPicker";
import { getDefaultTheme } from "@/lib/theme/themes";
import { filterVisibleAgents } from "@/stores/useAgentsStore";
import { useConfigStore } from "@/stores/useConfigStore";
import { selectAutoReady, useRoutingStore } from "@/stores/useRoutingStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSelectionStore } from "@/sync/selection-store";
import type { Theme } from "@/types/theme";

import { toNshChord } from "../../host/shortcut-bridge";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { colorHex, parseColor } from "../../state/theme-color";
import type { ModelControlsProps } from "../../ui/model-controls";

export type ModelPickerHostInput = {
  sessionId: () => string | null;
  focusInput: () => void;
};

const setPickerOpen = (open: boolean) => useUIStore.getState().setModelSelectorOpen(open);
const closePicker = () => setPickerOpen(false);

const camel = (token: string) => token.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

export function themeColor(color: string, theme: Theme): string {
  const token = /^var\(--([\w-]+)\)$/.exec(color)?.[1];
  if (!token) return color;
  if (token === "muted-foreground") return theme.colors.surface.mutedForeground;
  const [group, ...rest] = token.split("-");
  const key = camel(rest.join("-"));
  const palette = group === "status" ? theme.colors.status : group === "syntax" ? theme.colors.syntax.base : null;
  const value = palette ? Object.entries(palette).find(([name]) => name === key)?.[1] : undefined;
  return typeof value === "string" ? value : color;
}

export function restingColor(color: string, theme: Theme): string | undefined {
  const mixed = parseColor(`color-mix(in oklab, ${themeColor(color, theme)} 55%, ${theme.colors.surface.mutedForeground})`, theme.metadata.variant);
  return mixed ? colorHex(mixed) : undefined;
}

export function createModelPickerHost(
  input: ModelPickerHostInput,
  base: Pick<ModelControlsProps, "modelUnavailable" | "onSelectAgent" | "onSelectModel" | "onSelectVariant">,
): Partial<ModelControlsProps> {
  const data = useHook(() => {
    const target = useActiveSpaceTarget();
    const providers = useConfigStore((state) => state.providers);
    const { hiddenModels } = useProviderModelVisibility(target.directory);
    const lists = useModelLists(undefined, hiddenModels);
    const autoReady = useRoutingStore(selectAutoReady);
    const connectProvider = useConnectProviderAction(target.directory, closePicker);
    const space = useSpaceModelPicker(target, providers, setPickerOpen);
    const agentColor = useAgentColors();
    const theme = useContext(ThemeSystemContext)?.currentTheme ?? null;
    const models = useOpenCodeReadiness("models");
    const agentsReadiness = useOpenCodeReadiness("agents");
    return { models, agentsReadiness, hiddenModels, lists, autoReady, connectProvider, space, agentColor, theme };
  });

  const providers = select(useConfigStore, (state) => state.providers);
  const storeAgents = select(useConfigStore, (state) => state.agents);
  const providerId = select(useConfigStore, (state) => state.currentProviderId);
  const modelId = select(useConfigStore, (state) => state.currentModelId);
  const variantSelection = select(useConfigStore, (state) => state.currentVariantSelection);
  const storeVariant = select(useConfigStore, (state) => state.currentVariant);
  const storeAgentName = select(useConfigStore, (state) => state.currentAgentName);
  const efforts = select(useUIStore, (state) => state.lastUsedEfforts);
  const overrides = select(useUIStore, (state) => state.shortcutOverrides);
  const agentMissing = select(useConfigStore, (state) => isAgentMissingForDirectory(state, undefined, state.currentAgentName));
  const agents = computed(() => filterVisibleAgents(storeAgents()));

  const combo = (action: string) => getEffectiveShortcutCombo(action, overrides());
  const label = (action: string) => formatShortcutForDisplay(combo(action), "");
  const cycleAgentKeystroke = () => {
    const bound = combo("cycle_agent");
    return bound.includes(" ") ? "" : toNshChord(bound);
  };

  const variantForModel = (providerID: string, modelID: string): string | null | undefined => {
    const model = providers().find((provider) => provider.id === providerID)?.models.find((entry) => entry.id === modelID);
    const variants = listModelVariantIds(model?.variants ?? null);
    if (variants.length === 0) return undefined;
    const sessionId = input.sessionId();
    const selections = useSelectionStore.getState();
    const agentName = (sessionId ? selections.getSessionAgentSelection(sessionId) : null) ?? storeAgentName();
    if (sessionId && agentName) {
      const saved = selections.getAgentModelVariantForSession(sessionId, agentName, providerID, modelID);
      if (saved === null) return null;
      if (saved && variants.includes(saved)) return saved;
    }
    if (providerId() === providerID && modelId() === modelID) {
      const { override } = variantSelection();
      const current = override === null ? undefined : override ?? storeVariant();
      if (current && variants.includes(current)) return current;
    }
    return resolveEffortForModelSelection({
      providerID,
      modelID,
      variants,
      agents: agents(),
      agentName,
      configuredVariant: useConfigStore.getState().getDefaultVariantForModel(providerID, modelID),
      rememberedEffort: efforts()[effortMemoryKey(providerID, modelID)],
    });
  };

  return {
    testID: "composer-model",
    get agents() { return agents(); },
    get modelsReadiness() { return data().models; },
    get agentsReadiness() { return data().agentsReadiness; },
    get agentUnavailable() { return agentMissing(); },
    get variantOrigin(): ModelControlsProps["variantOrigin"] {
      const selection = variantSelection();
      const shown = selection.override === null ? undefined : selection.override ?? storeVariant();
      if (!shown || selection.override !== undefined) return "chosen";
      const own = agents().find((agent) => agent.name === storeAgentName())?.model;
      const variants = listModelVariantIds(providers().find((provider) => provider.id === providerId())?.models.find((entry) => entry.id === modelId())?.variants ?? null);
      const configured = [
        own?.providerID === providerId() && own.id === modelId() ? own.variant : undefined,
        useConfigStore.getState().getDefaultVariantForModel(providerId(), modelId()),
      ].some((candidate) => candidate !== undefined && variants.includes(candidate));
      return !configured && shown === efforts()[effortMemoryKey(providerId(), modelId())] ? "remembered" : "inherited";
    },
    get favoriteModels() { return data().lists.favoriteModelsList; },
    get recentModels() { return data().lists.recentModelsList; },
    get hiddenModels() { return data().hiddenModels; },
    get autoReady() { return data().autoReady; },
    get connectProvider() { return data().connectProvider; },
    get space() { return data().space ?? null; },
    get modelUnavailable() {
      const provider = providerId();
      return provider && data().space?.allows(provider) === false ? "refused" : base.modelUnavailable;
    },
    get modelShortcut() { return label("open_model_selector"); },
    get agentShortcut() { return label("cycle_agent"); },
    get thinkingShortcut() { return label("cycle_thinking_variant"); },
    get cycleAgentKeystroke() { return cycleAgentKeystroke(); },
    variantForModel,
    agentColor: (name: string) => {
      const theme = data().theme ?? getDefaultTheme(colorScheme() === "dark");
      return themeColor(data().agentColor(name).color, theme);
    },
    restingAgentColor: (name: string) => {
      const theme = data().theme ?? getDefaultTheme(colorScheme() === "dark");
      return restingColor(data().agentColor(name).color, theme) ?? theme.colors.surface.mutedForeground;
    },
    onSelectAgent: base.onSelectAgent,
    onSelectModel: base.onSelectModel,
    onSelectVariant: base.onSelectVariant,
    onRememberVariant: rememberEffort,
    onFocusInput: () => setTimeout(() => {
      if (!useUIStore.getState().isSettingsDialogOpen) input.focusInput();
    }, 0),
  };
}
