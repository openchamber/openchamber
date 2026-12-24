import { effect, Overlay, signal, Text, untracked, View, windowSize } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { useModelLists } from "@/hooks/useModelLists";
import { useRemoteCatalogDirectory } from "@/lib/locations/useRemoteCatalogDirectory";
import { listModelVariantIds } from "@/lib/modelVariants";
import type { ModelVariantSource } from "@/lib/modelVariants";
import type { SpaceTarget } from "@/lib/spaces/space-model-offer";
import { useSpaceModelPicker } from "@/lib/spaces/useSpaceModelPicker";
import type { SpaceModelPicker } from "@/lib/spaces/useSpaceModelPicker";
import { selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { dropdownTriggerVariants, DropdownTriggerEdges } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { ModelPickerList } from "./model-picker-list";
import type { ModelPickerEntry, ModelPickerProvider } from "./model-picker-list";
import { ProviderLogo } from "./provider-logo";
import { Select } from "./select";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";

export type ModelSelectionWithId = {
  providerID: string;
  modelID: string;
  displayName?: string;
  variant?: string;
  instanceId: string;
};

export type ModelRefEntry = { providerID: string; modelID: string };

export const generateInstanceId = (): string => `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

const CHIP_HEIGHT_CLASS = "h-7";
const DEFAULT_VARIANT_VALUE = "__default__";

function ModelChip(props: {
  model: ModelSelectionWithId;
  instanceIndex: number;
  totalSameModel: number;
  onRemove: () => void;
  testID?: string;
}) {
  const displayName = () => props.model.displayName || `${props.model.providerID}/${props.model.modelID}`;
  const label = () => (props.totalSameModel > 1 ? `${displayName()} (${props.instanceIndex})` : displayName());
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return (
    <View testID={props.testID} class={`flex-row items-center gap-1.5 px-2 rounded-md bg-interactive-selection/20 border border-edge-muted ${CHIP_HEIGHT_CLASS}`}>
      <ProviderLogo providerId={props.model.providerID} class="h-3.5 w-3.5" />
      <Text testID={partID("label")} class="text-[12.5px] leading-[18px] font-medium truncate max-w-[140px]">
        {label()}
      </Text>
      <View testID={partID("remove")} role="button" onPress={props.onRemove} class="text-muted-foreground hover:text-foreground ms-0.5">
        <Icon name="close" class="h-3.5 w-3.5" />
      </View>
    </View>
  );
}

export type ModelMultiSelectProps = {
  selectedModels: ModelSelectionWithId[];
  onAdd: (model: ModelSelectionWithId) => void;
  onRemove: (index: number) => void;
  onUpdate?: (index: number, model: ModelSelectionWithId) => void;
  minModels?: number;
  addButtonLabel?: string;
  showChips?: boolean;
  maxModels?: number;
  addButtonClassName?: string;
  dropdownSide?: "top" | "bottom";
  dropdownClassName?: string;
  containerClassName?: string;
  triggerIcon?: JSX.Element;
  portal?: boolean;
  addButtonAriaLabel?: string;
  addButtonTooltip?: string;
  spaceTarget?: SpaceTarget | null;
  providers?: ModelPickerProvider[];
  providerOrder?: string[];
  onProviderOrderChange?: (order: string[]) => void;
  favoriteModels?: ModelPickerEntry[];
  recentModels?: ModelPickerEntry[];
  hiddenModels?: ModelRefEntry[];
  isFavoriteModel?: (providerID: string, modelID: string) => boolean;
  onToggleFavoriteModel?: (providerID: string, modelID: string) => void;
  isMobile?: boolean;
  space?: SpaceModelPicker | null;
  testID?: string;
};

type ProviderModel = { id?: string; name?: unknown; variants?: ModelVariantSource };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export function ModelMultiSelect(props: ModelMultiSelectProps) {
  const isOpenSignal = signal(false);
  const isOpen = () => isOpenSignal();
  const searchQuery = signal("");
  const availableHeight = signal<number | null>(null);
  const popupWidth = signal(420);
  let trigger: ViewRef | undefined;
  const anchor = signal<ViewRef | undefined>(undefined);

  const setOpen = (next: boolean) => isOpenSignal.set(next);

  const own = props.providers ? null : useHook(() => {
    const catalogDirectory = useRemoteCatalogDirectory(props.spaceTarget?.directory);
    const providers: ModelPickerProvider[] = useConfigStore((state) => selectProvidersForDirectory(state, catalogDirectory));
    const { favoriteModelsList, recentModelsList } = useModelLists(catalogDirectory);
    const space = useSpaceModelPicker(props.spaceTarget ?? null, providers, setOpen);
    return { providers, favoriteModelsList, recentModelsList, space };
  });
  const storeProviderOrder = select(useUIStore, (state) => state.providerOrder);
  const storeHiddenModels = select(useUIStore, (state) => state.hiddenModels);
  const storeFavorites = select(useUIStore, (state) => state.favoriteModels);
  const storeIsMobile = select(useUIStore, (state) => state.isMobile);

  const providers = () => props.providers ?? own?.().providers ?? [];
  const favoriteModels = () => props.favoriteModels ?? own?.().favoriteModelsList ?? [];
  const recentModels = () => props.recentModels ?? own?.().recentModelsList ?? [];
  const hiddenModels = () => props.hiddenModels ?? (own ? storeHiddenModels() : []);
  const providerOrder = () => props.providerOrder ?? (own ? storeProviderOrder() : []);
  const onProviderOrderChange = () => props.onProviderOrderChange ?? (own ? (order: string[]) => useUIStore.getState().setProviderOrder(order) : undefined);
  const isMobile = () => props.isMobile ?? (own ? storeIsMobile() : false);
  const space = () => props.space !== undefined ? props.space : own?.().space ?? null;
  const isFavorite = (providerID: string, modelID: string) => {
    if (props.isFavoriteModel) return props.isFavoriteModel(providerID, modelID);
    if (!own) return false;
    storeFavorites();
    return useUIStore.getState().isFavoriteModel(providerID, modelID);
  };
  const toggleFavorite = (providerID: string, modelID: string) => {
    if (props.onToggleFavoriteModel) props.onToggleFavoriteModel(providerID, modelID);
    else if (own) useUIStore.getState().toggleFavoriteModel(providerID, modelID);
  };
  const isSingleSelect = () => props.maxModels === 1;
  const canAddModel = () => props.maxModels === undefined || props.selectedModels.length < props.maxModels || isSingleSelect();
  const partID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const modelCounts = () => {
    const counts = new Map<string, number>();
    for (const model of props.selectedModels) {
      const key = `${model.providerID}:${model.modelID}`;
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  };
  const instanceIndex = (model: ModelSelectionWithId) =>
    props.selectedModels
      .filter((other) => other.providerID === model.providerID && other.modelID === model.modelID)
      .findIndex((other) => other.instanceId === model.instanceId) + 1;

  const close = () => {
    isOpenSignal.set(false);
    searchQuery.set("");
  };

  const measure = async () => {
    const at = await trigger?.measure();
    if (!at) return;
    const { height: viewportHeight, width: viewportWidth } = windowSize();
    const top = at.pagePosition.y;
    const bottom = top + at.bounds.size.height;
    const side = props.dropdownSide ?? "top";
    if (props.portal) {
      popupWidth.set(Math.min(420, viewportWidth - 32));
      const room = side === "top" ? top - 16 : viewportHeight - bottom - 16;
      availableHeight.set(clamp(room - 112, 160, 320));
      return;
    }
    popupWidth.set(Math.min(420, viewportWidth - 32));
    if (side === "bottom") {
      availableHeight.set(clamp(viewportHeight - bottom - 16 - 112, 160, 320));
      return;
    }
    availableHeight.set(clamp(top - 16, 150, 300));
  };

  effect(() => {
    if (isOpen() && anchor()) void untracked(measure);
  });

  effect(() => {
    if (!canAddModel() && untracked(isOpen)) close();
  });

  const handleSelectModel = (entry: ModelPickerEntry) => {
    const nextModel: ModelSelectionWithId = {
      providerID: entry.providerID,
      modelID: entry.modelID,
      displayName: String(entry.model.name ?? "") || entry.modelID,
      instanceId: generateInstanceId(),
    };
    if (isSingleSelect() && props.selectedModels.length > 0 && props.onUpdate) props.onUpdate(0, nextModel);
    else props.onAdd(nextModel);
    if (isSingleSelect()) close();
  };

  const labels = () => ({
    searchPlaceholder: t("multirun.modelMultiSelect.search.placeholder"),
    list: t("chat.modelControls.modelListAria"),
    noResults: t("multirun.modelMultiSelect.search.noResults"),
    favorites: t("multirun.modelMultiSelect.sections.favorites"),
    recent: t("multirun.modelMultiSelect.sections.recent"),
    keyboardHint: t("multirun.modelMultiSelect.keyboard.hint"),
    favorite: t("settings.agents.modelSelector.actions.favorite"),
    unfavorite: t("settings.agents.modelSelector.actions.unfavorite"),
    provider: t("chat.modelControls.provider"),
    capabilities: t("chat.modelControls.capabilities"),
    capabilityToolCalling: t("chat.modelControls.capability.toolCalling"),
    capabilityReasoning: t("chat.modelControls.capability.reasoning"),
    input: t("chat.modelControls.input"),
    output: t("chat.modelControls.output"),
    costPerMillion: t("chat.modelControls.costPerMillion"),
  });

  const triggerButton = () => (
    <TooltipPressable
      testID={partID("add")}
      ref={(node: ViewRef) => {
        trigger = node;
        anchor.set(node);
      }}
      role="button"
      accessibilityLabel={props.addButtonAriaLabel}
      accessibilityState={{ disabled: !canAddModel(), expanded: isOpen() }}
      disabled={!canAddModel()}
      onPress={() => setOpen(!isOpen())}
      class={`${dropdownTriggerVariants({ size: "default" })} self-start ${props.addButtonClassName ?? ""}`}
    >
      <DropdownTriggerEdges />
      {props.triggerIcon ?? <Icon name="add" class="h-3.5 w-3.5 me-1" />}
      <Text>{props.addButtonLabel ?? t("multirun.modelMultiSelect.actions.addModel")}</Text>
    </TooltipPressable>
  );

  const popup = () => (
    <Overlay
      anchor={anchor() ?? null}
      placement={(props.dropdownSide ?? "top") === "top" ? "top" : "bottom"}
      align="start"
      offset={4}
      margin={16}
      onPressOutside={close}
      onCancel={close}
    >
      <View
        testID={partID("popup")}
        class={`flex-col overflow-hidden rounded-xl border border-edge shadow-lg bg-surface-elevated ${props.dropdownClassName ?? ""}`}
        style={{ width: popupWidth() }}
      >
        <ModelPickerList
          providers={providers()}
          providerOrder={providerOrder()}
          favoriteModels={favoriteModels()}
          recentModels={recentModels()}
          hiddenModels={hiddenModels()}
          space={space()}
          searchQuery={searchQuery()}
          onSearchQueryChange={(next: string) => searchQuery.set(next)}
          onSelect={handleSelectModel}
          labels={labels()}
          selectionCount={(entry: ModelPickerEntry) => modelCounts().get(`${entry.providerID}:${entry.modelID}`) || 0}
          disabled={!canAddModel()}
          maxHeightClassName="flex-1"
          maxHeightStyle={{ maxHeight: availableHeight() ?? 300 }}
          sectionRail={!isMobile()}
          stickyHeaders={isMobile()}
          onReorderProvider={!isMobile() ? onProviderOrderChange() : undefined}
          tooltipsEnabled={isOpen()}
          isFavorite={(entry: ModelPickerEntry) => isFavorite(entry.providerID, entry.modelID)}
          onToggleFavorite={(entry: ModelPickerEntry) => toggleFavorite(entry.providerID, entry.modelID)}
          onEscape={close}
        />
      </View>
    </Overlay>
  );

  const variantRow = (model: ModelSelectionWithId, index: number) => {
    const provider = providers().find((candidate: ModelPickerProvider) => candidate.id === model.providerID);
    const models: ProviderModel[] = provider?.models ?? [];
    const variantKeys = listModelVariantIds(models.find((candidate) => candidate.id === model.modelID)?.variants ?? null);
    if (variantKeys.length === 0) return null;
    const variantValue = model.variant ?? DEFAULT_VARIANT_VALUE;
    const defaultLabel = t("multirun.modelMultiSelect.variant.default");
    return (
      <Select
        testID={partID(`variant-${index}`)}
        label={t("multirun.modelMultiSelect.variant.placeholder")}
        placeholder={t("multirun.modelMultiSelect.variant.placeholder")}
        value={variantValue}
        fitContent
        triggerClass="gap-1.5"
        options={[
          { value: DEFAULT_VARIANT_VALUE, title: defaultLabel },
          ...variantKeys.map((variant) => ({ value: variant, title: variant })),
        ]}
        renderValue={(option) => (
          <View class="flex-row items-center gap-1.5">
            <Icon
              name="brain-ai-3"
              class={`h-3.5 w-3.5 shrink-0 ${variantValue === DEFAULT_VARIANT_VALUE ? "text-muted-foreground" : "text-status-info"}`}
            />
            <Text>{option?.title ?? t("multirun.modelMultiSelect.variant.placeholder")}</Text>
          </View>
        )}
        onValueChange={(value) => {
          if (!props.onUpdate) return;
          props.onUpdate(index, { ...model, variant: value === DEFAULT_VARIANT_VALUE ? undefined : value });
        }}
      />
    );
  };

  return (
    <View testID={props.testID} class="gap-2">
      <View class="flex-row flex-wrap gap-1.5 items-center">
        <View class={`relative ${props.containerClassName ?? ""}`}>
          {props.addButtonTooltip ? (
            <Tooltip testID={partID("add-tooltip")} content={props.addButtonTooltip}>
              {triggerButton()}
            </Tooltip>
          ) : (
            triggerButton()
          )}
          {isOpen() && canAddModel() ? popup() : null}
        </View>
        {props.showChips !== false && props.selectedModels.length > 0 ? (
          <View class="flex-col gap-2 w-full">
            {props.selectedModels.map((model, index) => (
              <View testID={partID(`row-${index}`)} class="flex-row items-center gap-2 min-w-0">
                <ModelChip
                  testID={partID(`chip-${index}`)}
                  model={model}
                  instanceIndex={instanceIndex(model)}
                  totalSameModel={modelCounts().get(`${model.providerID}:${model.modelID}`) || 1}
                  onRemove={() => props.onRemove(index)}
                />
                {variantRow(model, index)}
              </View>
            ))}
          </View>
        ) : null}
      </View>
      {props.minModels !== undefined && props.selectedModels.length < props.minModels ? (
        <Text testID={partID("validation")} class="text-[12px] leading-[17px] text-muted-foreground">
          {props.maxModels !== undefined
            ? t("multirun.modelMultiSelect.validation.minToMax", { min: props.minModels, max: props.maxModels })
            : t("multirun.modelMultiSelect.validation.minOnly", { min: props.minModels })}
        </Text>
      ) : null}
    </View>
  );
}
