import { computed, effect, signal, Text, View, windowSize } from "nsh";

import { formatEffortLabel, getEffortTone } from "@/components/chat/mobileControlsUtils";
import { useModelLists } from "@/hooks/useModelLists";
import { useProviderModelVisibility } from "@/hooks/useProviderModelVisibility";
import { AUTO_MODEL_ID, AUTO_PROVIDER_ID, isAutoModel } from "@/lib/routing/autoModel";
import { listModelVariantIds } from "@/lib/modelVariants";
import type { ModelVariantSource } from "@/lib/modelVariants";
import { I18nContext } from "@/lib/i18n/react-context";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { useRemoteCatalogDirectory } from "@/lib/locations/useRemoteCatalogDirectory";
import { useSpaceModelPicker } from "@/lib/spaces/useSpaceModelPicker";
import type { SpaceModelPicker } from "@/lib/spaces/useSpaceModelPicker";
import type { ProviderWithModelList } from "@/stores/config/types";
import { useOpenCodeReadiness } from "@/hooks/useOpenCodeReadiness";
import { selectCatalogLoadedForDirectory, selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { selectAutoReady, useRoutingStore } from "@/stores/useRoutingStore";
import { useUIStore } from "@/stores/useUIStore";
import { afterPageShows } from "../host/open-reads";
import { direction, t } from "../lib/i18n";
import { provide, useHook } from "../state/hooks/use-hook";
import { i18nContextValue } from "../state/i18n-bridge";
import { cx } from "./class-names";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { DropdownTriggerEdges, dropdownTriggerVariants, INLINE_DROPDOWN_TRIGGER_CLASS } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { ModelPickerList } from "./model-picker-list";
import type { ModelPickerEntry } from "./model-picker-list";
import { ProviderLogo } from "./provider-logo";
import { rowTooltip } from "./row-tooltip";
import { Spinner } from "./spinner";
import { ThinkingLevelMenu } from "./thinking-level-menu";

export type ModelSelectorReadiness = { isReady: boolean; isUnavailable: boolean };

export type ModelSelectorHiddenModel = { providerID: string; modelID: string };

export type ModelSelectorVariantKey = {
  key: string;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  isComposing?: boolean;
};

export type ModelSelectorProps = {
  providerId: string;
  modelId: string;
  onChange: (providerId: string, modelId: string) => void;
  variant?: string | null;
  onVariantChange?: (variant: string | undefined) => void;
  class?: string;
  allowedProviderIds?: string[];
  isModelAllowed?: (providerId: string, modelId: string) => boolean;
  placeholder?: string;
  tooltipsEnabled?: boolean;
  dropdownPortalToBody?: boolean;
  directory?: string | null;
  spaceDirectory?: string | null;
  compact?: boolean;
  offerAuto?: boolean;
  triggerTooltip?: string;
  disabled?: boolean;
  remote?: boolean;
  readiness?: ModelSelectorReadiness;
  autoReady?: boolean;
  spaceCatalogDirectory?: string;
  hiddenModels?: ModelSelectorHiddenModel[];
  favoriteModelsList?: ModelPickerEntry[];
  recentModelsList?: ModelPickerEntry[];
  space?: SpaceModelPicker | null;
  deviceIsMobile?: boolean;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const EFFORT_TONE_CLASS = {
  default: "text-muted-foreground",
  info: "text-status-info-text opacity-75",
  warning: "text-status-warning-text opacity-75",
  error: "text-status-error-text opacity-75",
} as const;

const NOT_READY: ModelSelectorReadiness = { isReady: false, isUnavailable: false };

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const entryKey = (entry: { providerID: string; modelID: string }) => `${entry.providerID}/${entry.modelID}`;

export function ModelSelector(props: ModelSelectorProps) {
  const ownReadiness = useHook(() => useOpenCodeReadiness("models", props.directory, true));
  const readiness = () => props.readiness ?? ownReadiness() ?? NOT_READY;
  const canOpen = () => readiness().isReady && props.disabled !== true;
  const isAutoSelected = () => isAutoModel(props.providerId, props.modelId);
  const ownSpaceCatalog = useHook(() => useRemoteCatalogDirectory(props.spaceDirectory));
  const catalogDirectory = () => (props.directory === undefined ? props.spaceCatalogDirectory ?? ownSpaceCatalog() : props.directory);
  const providers = (): ProviderWithModelList[] => useConfigStore((state) => selectProvidersForDirectory(state, catalogDirectory()));
  // React's ModelSelector resolves the favorite and recent lists itself; a caller can still hand its own.
  const ownLists = useHook(() => useModelLists(catalogDirectory(), props.hiddenModels));
  const ownVisibility = useHook(() => useProviderModelVisibility(props.directory ?? props.spaceDirectory ?? null));
  const hiddenModels = () => props.hiddenModels ?? ownVisibility().hiddenModels;
  const ownAutoReady = useHook(() => useRoutingStore(selectAutoReady));
  const spaceTarget = computed(() => {
    const directory = props.spaceDirectory ?? props.directory ?? null;
    return directory ? { requestId: null, directory } : null;
  });
  const favoriteModels = () => props.favoriteModelsList ?? ownLists().favoriteModelsList;
  const recentModels = () => props.recentModelsList ?? ownLists().recentModelsList;
  effect(() => {
    const target = props.directory;
    if (target === undefined) return;
    const load = () => void useConfigStore.getState().loadProviders({ directory: target });
    if (selectCatalogLoadedForDirectory(useConfigStore.getState(), "models", target)) return afterPageShows(load);
    load();
  });
  const storeIsMobile = () => useUIStore((state) => state.isMobile);
  const providerOrder = () => useUIStore((state) => state.providerOrder);
  const isActuallyMobile = () => storeIsMobile() || props.deviceIsMobile === true;
  const remote = () => props.remote ?? Boolean(nodeIdOfLocation(props.directory));

  const mobilePanelOpen = signal(false);
  const dropdownOpen = signal(false);
  const ownSpace = useHook(() => useSpaceModelPicker(spaceTarget(), providers(), (open) => (isActuallyMobile() ? mobilePanelOpen : dropdownOpen).set(open)), [provide(I18nContext, i18nContextValue)]);
  const searchQuery = signal("");
  const pendingVariants = signal<ReadonlyMap<string, string | undefined>>(new Map());
  const renderVersion = signal(0);

  const autoEntry = (): ModelPickerEntry | null => (props.offerAuto && (props.autoReady ?? ownAutoReady())
    ? { providerID: AUTO_PROVIDER_ID, modelID: AUTO_MODEL_ID, model: { id: AUTO_MODEL_ID, name: t("chat.modelControls.autoModel") } }
    : null);

  const variantOptions = (providerId: string, modelId: string) => {
    const provider = providers().find((entry) => entry.id === providerId);
    // SAFETY: catalog models carry OpenCode's variants shape (array of { id } or record keyed by id).
    const model = provider?.models?.find((entry) => entry.id === modelId) as { variants?: ModelVariantSource } | undefined;
    return listModelVariantIds(model?.variants);
  };

  const currentVariants = () => (props.providerId && props.modelId && !isAutoSelected() ? variantOptions(props.providerId, props.modelId) : []);
  const normalizedVariant = () => (props.variant && currentVariants().includes(props.variant) ? props.variant : undefined);

  const closePicker = () => {
    mobilePanelOpen.set(false);
    dropdownOpen.set(false);
    searchQuery.set("");
    pendingVariants.set(new Map());
  };

  const cycleEntryVariant = (entry: ModelPickerEntry, step: 1 | -1, applyImmediatelyIfSelected: boolean) => {
    const onVariantChange = props.onVariantChange;
    if (!onVariantChange) return false;
    const options = variantOptions(entry.providerID, entry.modelID);
    if (options.length === 0) return false;
    const key = entryKey(entry);
    const isCurrent = entry.providerID === props.providerId && entry.modelID === props.modelId;
    const pending = pendingVariants();
    const currentValue = pending.has(key) ? pending.get(key) : (isCurrent ? normalizedVariant() : undefined);
    const list: Array<string | undefined> = [undefined, ...options];
    const index = list.indexOf(currentValue);
    const nextValue = list[((index >= 0 ? index : 0) + step + list.length) % list.length];
    pendingVariants.set(new Map(pending).set(key, nextValue));
    if (applyImmediatelyIfSelected && isCurrent) onVariantChange(nextValue);
    renderVersion.set(renderVersion() + 1);
    return true;
  };

  const handleVariantKey = (event: ModelSelectorVariantKey, entry: ModelPickerEntry) => {
    if (!props.onVariantChange || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return false;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return false;
    const forwardKey = direction() === "rtl" ? "ArrowLeft" : "ArrowRight";
    return cycleEntryVariant(entry, event.key === forwardKey ? 1 : -1, false);
  };

  const renderThinkingSlot = (entry: ModelPickerEntry, state: { isHighlighted: boolean; isSelected: boolean }) => {
    if (!props.onVariantChange || (!state.isHighlighted && !state.isSelected)) return null;
    if (variantOptions(entry.providerID, entry.modelID).length === 0) return null;
    const key = entryKey(entry);
    const pending = pendingVariants();
    const hasPending = pending.has(key);
    const effective = hasPending ? pending.get(key) : (state.isSelected ? normalizedVariant() : undefined);
    const displayLabel = effective ? formatEffortLabel(effective) : t("chat.modelControls.default");
    const tone = state.isHighlighted
      ? (hasPending ? "text-interactive-selection-foreground" : "text-interactive-selection-foreground/70 hover:text-interactive-selection-foreground")
      : (hasPending ? "text-foreground" : "text-muted-foreground hover:text-foreground");
    return (
      <View
        testID={part(props.testID, `thinking-${key}`)}
        role="button"
        accessibilityLabel={`${t("chat.modelControls.thinking")}: ${displayLabel}`}
        tooltip={rowTooltip(t("chat.modelControls.thinking"))}
        focusable={false}
        onPress={() => cycleEntryVariant(entry, 1, true)}
        class={cx("-mx-1 flex-row rounded px-1 transition-colors hover:bg-interactive-hover", tone)}
      >
        <Text class="whitespace-nowrap text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">
          <Text class="opacity-60">/ </Text>
          {displayLabel.toLowerCase()}
        </Text>
      </View>
    );
  };

  const handleSelect = (entry: ModelPickerEntry) => {
    const key = entryKey(entry);
    const pending = pendingVariants();
    const hasPending = pending.has(key);
    props.onChange(entry.providerID, entry.modelID);
    if (props.onVariantChange && hasPending) props.onVariantChange(pending.get(key));
    if (!remote() && !isAutoModel(entry.providerID, entry.modelID)) useUIStore.getState().addRecentModel(entry.providerID, entry.modelID);
    closePicker();
  };

  const handleSelectNone = () => {
    props.onChange("", "");
    props.onVariantChange?.(undefined);
    closePicker();
  };

  const labels = () => ({
    searchPlaceholder: t("settings.agents.modelSelector.searchPlaceholder"),
    list: t("chat.modelControls.modelListAria"),
    noResults: t("settings.agents.modelSelector.state.noModelsFound"),
    favorites: t("settings.agents.modelSelector.section.favorites"),
    recent: t("settings.agents.modelSelector.section.recent"),
    keyboardHint: t("settings.agents.modelSelector.keyboardHints"),
    notSelected: props.placeholder || t("settings.agents.modelSelector.notSelected"),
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

  const selectedModel = () => (props.providerId && props.modelId ? { providerID: props.providerId, modelID: props.modelId } : null);
  const displayReady = () => readiness().isReady || selectedModel() !== null;
  const triggerLabel = () => {
    if (!props.providerId || !props.modelId) return props.placeholder || t("settings.agents.modelSelector.notSelected");
    if (isAutoSelected()) return t("chat.modelControls.autoModel");
    const provider = providers().find((entry) => entry.id === props.providerId);
    const name = provider?.models?.find((entry) => entry.id === props.modelId)?.name?.trim();
    return name || props.modelId;
  };
  const pendingLabel = () => (readiness().isUnavailable ? t("common.unavailable") : t("common.loading"));

  const picker = () => {
    const mobile = isActuallyMobile();
    const hidden = hiddenModels();
    return (
      <ModelPickerList
        testID={part(props.testID, "picker")}
        providers={providers()}
        providerOrder={remote() ? [] : providerOrder()}
        favoriteModels={remote() ? [] : favoriteModels()}
        recentModels={remote() ? [] : recentModels()}
        searchQuery={searchQuery()}
        onSearchQueryChange={(value: string) => searchQuery.set(value)}
        onSelect={handleSelect}
        labels={labels()}
        selectedModel={selectedModel()}
        leadingEntry={autoEntry()}
        hiddenModels={props.onVariantChange
          ? hidden.filter((entry) => entry.providerID !== props.providerId || entry.modelID !== props.modelId)
          : hidden}
        allowedProviderIds={props.allowedProviderIds}
        isModelAllowed={props.isModelAllowed}
        space={props.space === undefined ? ownSpace() : props.space}
        includeNotSelected
        onSelectNone={handleSelectNone}
        onEscape={closePicker}
        tooltipsEnabled={props.tooltipsEnabled !== false && (mobile ? mobilePanelOpen() : dropdownOpen())}
        isFavorite={(entry: ModelPickerEntry) => !remote() && useUIStore.getState().isFavoriteModel(entry.providerID, entry.modelID)}
        onToggleFavorite={remote() ? undefined : (entry: ModelPickerEntry) => useUIStore.getState().toggleFavoriteModel(entry.providerID, entry.modelID)}
        onVariantKey={props.onVariantChange ? handleVariantKey : undefined}
        renderRowEnd={props.onVariantChange ? renderThinkingSlot : undefined}
        renderVersion={renderVersion()}
        {...(mobile ? {
          autoFocus: false,
          maxHeightClass: "min-h-0 flex-1",
          providersStartCollapsed: true,
          showKeyboardHints: false,
        } : {
          sectionRail: true,
          stickyHeaders: false,
          onReorderProvider: remote() ? undefined : (order: string[]) => useUIStore.getState().setProviderOrder(order),
        })}
      />
    );
  };

  const pendingMark = (size: string) => (readiness().isUnavailable
    ? <Icon testID={part(props.testID, "status-icon")} name="error-warning" class={cx(size, "text-muted-foreground")} />
    : <View testID={part(props.testID, "status-icon")} class="text-muted-foreground"><Spinner class={size} /></View>);

  const mark = (logoClass: string, iconClass: string, placeholderClass: string) => {
    if (isAutoSelected()) return <Icon testID={part(props.testID, "mark")} name="openchamber" class={iconClass} />;
    if (props.providerId) return <ProviderLogo testID={part(props.testID, "mark")} providerId={props.providerId} class={logoClass} />;
    return <Icon testID={part(props.testID, "mark")} name="pencil-ai" class={placeholderClass} />;
  };

  const mobileSelector = () => (
    <>
      <View
        testID={part(props.testID, "trigger")}
        role="button"
        accessibilityLabel={displayReady() ? triggerLabel() : pendingLabel()}
        accessibilityState={{ disabled: !canOpen(), expanded: mobilePanelOpen() }}
        disabled={!canOpen()}
        onPress={canOpen() ? () => mobilePanelOpen.set(true) : undefined}
        class={cx(dropdownTriggerVariants({ size: "mobile" }), "max-w-full self-start", props.class)}
      >
        <DropdownTriggerEdges />
        <View class="min-w-0 shrink flex-row items-center gap-2">
          {displayReady() ? mark("h-3.5 w-3.5 shrink-0", "size-4 shrink-0", "size-4 shrink-0 text-muted-foreground") : (
            <>
              {pendingMark(readiness().isUnavailable ? "size-4 shrink-0" : "h-3.5 w-3.5")}
              <Text testID={part(props.testID, "label")} class={cx(META, "text-muted-foreground")}>{pendingLabel()}</Text>
            </>
          )}
          {displayReady() ? (
            <Text testID={part(props.testID, "label")} class={cx(META, "min-w-0 shrink truncate font-medium text-foreground")}>{triggerLabel()}</Text>
          ) : null}
        </View>
        <Icon testID={part(props.testID, "chevron")} name="arrow-down-s" class="size-4 shrink-0 text-muted-foreground" />
      </View>
      <MobileOverlayPanel
        testID={part(props.testID, "panel")}
        open={mobilePanelOpen()}
        onClose={closePicker}
        title={t("settings.agents.modelSelector.title")}
        scrollContent={false}
      >
        {picker()}
      </MobileOverlayPanel>
    </>
  );

  const desktopSelector = () => {
    const showVariantMenu = props.compact !== true && displayReady() && Boolean(props.onVariantChange) && currentVariants().length > 0 && !isAutoSelected();
    const chevron = (name: string) => <Icon testID={part(props.testID, name)} name="arrow-down-s" class="size-4 shrink-0 text-muted-foreground" />;
    const tooltipLabel = props.triggerTooltip ?? (props.compact && displayReady() ? triggerLabel() : undefined);
    const trigger = (
      <View
        testID={part(props.testID, "trigger")}
        role="button"
        accessibilityLabel={displayReady() ? triggerLabel() : pendingLabel()}
        accessibilityState={{ disabled: !canOpen(), expanded: canOpen() && dropdownOpen() }}
        disabled={!canOpen()}
        tooltip={rowTooltip(tooltipLabel, { side: "bottom" })}
        class={cx(
          props.class,
          INLINE_DROPDOWN_TRIGGER_CLASS,
          "gap-1.5 ps-1.5",
          showVariantMenu ? "pe-0.5" : "-ms-1.5 pe-1.5",
          canOpen() ? "hover:bg-interactive-hover/50" : "opacity-60",
        )}
      >
        {!displayReady() ? (
          <>
            {pendingMark("size-4 shrink-0")}
            {props.compact ? null : (
              <Text testID={part(props.testID, "label")} class={cx(META, "whitespace-nowrap font-medium text-muted-foreground")}>{pendingLabel()}</Text>
            )}
          </>
        ) : (
          <>
            {mark("size-[17px] shrink-0", "size-4 shrink-0", "size-4 shrink-0 text-muted-foreground")}
            {props.compact ? null : (
              <Text
                testID={part(props.testID, "label")}
                class={cx(META, "max-w-[256px] truncate text-start font-medium", props.providerId && props.modelId ? "text-foreground" : "text-muted-foreground")}
              >
                {triggerLabel()}
              </Text>
            )}
          </>
        )}
        {!props.compact && !showVariantMenu ? chevron("chevron") : null}
      </View>
    );
    const modelMenu = (
      <DropdownMenu
        testID={part(props.testID, "menu")}
        portalToBody={props.dropdownPortalToBody}
        trigger={trigger}
        open={canOpen() && dropdownOpen()}
        onOpenChange={(open) => {
          if (!open) closePicker();
          else if (canOpen()) dropdownOpen.set(true);
        }}
        align="start"
        contentClass={`w-[424px] max-w-[${windowSize().width - 32}px] flex-col p-0`}
      >
        {picker()}
      </DropdownMenu>
    );
    const onVariantChange = props.onVariantChange;
    if (!showVariantMenu || !onVariantChange) return modelMenu;
    const variantLabel = normalizedVariant() ? formatEffortLabel(normalizedVariant()) : t("chat.modelControls.default");
    return (
      <View testID={part(props.testID, "group")} class="-ms-1.5 min-w-0 max-w-full flex-row items-center self-start">
        {modelMenu}
        <ThinkingLevelMenu
          contentProps={{ portalToBody: props.dropdownPortalToBody }}
          variants={currentVariants()}
          value={normalizedVariant()}
          onSelect={onVariantChange}
          trigger={(
            <View
              testID={part(props.testID, "variant")}
              role="button"
              accessibilityLabel={`${t("chat.modelControls.thinking")}: ${variantLabel}`}
              accessibilityState={{ disabled: !canOpen() }}
              disabled={!canOpen()}
              class={cx(INLINE_DROPDOWN_TRIGGER_CLASS, "shrink-0 gap-1 ps-1 pe-1.5", canOpen() ? "hover:bg-interactive-hover/50" : "opacity-60")}
            >
              <Text accessibilityElementsHidden class={cx(META, "text-muted-foreground/60")}>/</Text>
              <Text testID={part(props.testID, "variant-label")} class={cx(META, "whitespace-nowrap font-medium", EFFORT_TONE_CLASS[getEffortTone(normalizedVariant())])}>
                {variantLabel.toLowerCase()}
              </Text>
              {chevron("variant-chevron")}
            </View>
          )}
        />
      </View>
    );
  };

  return () => (isActuallyMobile() ? mobileSelector() : desktopSelector());
}
