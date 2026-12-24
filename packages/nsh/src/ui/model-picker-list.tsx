import { cleanup, computed, effect, keymap, List, PanResponder, signal, Text, untracked, View, windowSize } from "nsh";
import type { InputRef, JSX, ListRef, MouseEvent, ViewRef } from "nsh";
import { Scrollbar } from "nsh/base";
import type { ModelPickerRailSection } from "@/components/model-picker/useModelPickerSectionRail";
import { mergeModelMetadataWithLiveModel } from "@/lib/modelMetadata";
import { getModelDisplayName as getSharedModelDisplayName } from "@/lib/modelDisplay";
import { listModelVariantIds, type ModelVariantSource } from "@/lib/modelVariants";
import { matchesRankQuery } from "@/lib/search/fuzzySearch";
import type { SpaceModelPicker } from "@/lib/spaces/useSpaceModelPicker";
import { useConfigStore } from "@/stores/useConfigStore";
import { useModelPickerSectionsStore } from "@/stores/useModelPickerSectionsStore";
import type { ModelMetadata } from "@/types";

import { currentIntlLocale, direction } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Input } from "./input/input";
import { modelPickerKeyEvent, type ModelPickerKeyEvent } from "./model-picker-key";
import { ROW_HEIGHTS, rowReveal, rowSizeKind, rowsHeight } from "./model-picker-rows";
import { ModelPickerSectionRail } from "./model-picker-section-rail";
import { alwaysShowScrollbars } from "./overlay-scrollbar/overlay-scrollbar";
import { ProviderLogo } from "./provider-logo";
import { fadeMask, scrollEdges } from "./scroll-shadow";
import { TooltipContent } from "./tooltip";

type ProviderModel = Parameters<typeof mergeModelMetadataWithLiveModel>[1];

export type ModelPickerProvider = {
  id: string;
  name?: string;
  models?: ProviderModel[];
};

export type ModelPickerEntry = {
  model: ProviderModel;
  providerID: string;
  modelID: string;
};

type HiddenModel = { providerID: string; modelID: string };

export type ModelPickerLabels = {
  searchPlaceholder: string;
  list: string;
  noResults: string;
  favorites: string;
  recent: string;
  keyboardHint: string;
  notSelected?: string;
  favorite?: string;
  unfavorite?: string;
  provider?: string;
  capabilities?: string;
  capabilityToolCalling?: string;
  capabilityReasoning?: string;
  input?: string;
  output?: string;
  costPerMillion?: string;
};

export type { ModelPickerKeyEvent } from "./model-picker-key";

export type ModelPickerSectionsState = {
  collapsedSections: Record<string, boolean>;
  toggleSection: (key: string) => void;
  setSectionCollapsed: (key: string, collapsed: boolean) => void;
};

export type ModelPickerListProps = {
  clipCorners?: boolean;
  overlayScrollbar?: boolean;
  providers: ModelPickerProvider[];
  favoriteModels: readonly ModelPickerEntry[];
  recentModels: readonly ModelPickerEntry[];
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onSelect: (entry: ModelPickerEntry) => void;
  labels: ModelPickerLabels;
  selectedModel?: { providerID: string; modelID: string } | null;
  leadingEntry?: ModelPickerEntry | null;
  leadingAction?: { label: string; icon: JSX.Element; onSelect: () => void } | null;
  onEntryDetails?: (entry: ModelPickerEntry) => void;
  providersStartCollapsed?: boolean;
  showKeyboardHints?: boolean;
  searchAction?: { label: string; icon: IconName; onSelect: () => void; iconOnly?: boolean; disabled?: boolean } | null;
  hiddenModels?: HiddenModel[];
  allowedProviderIds?: string[];
  isModelAllowed?: (providerID: string, modelID: string) => boolean;
  space?: SpaceModelPicker | null;
  includeNotSelected?: boolean;
  onSelectNone?: () => void;
  selectionCount?: (entry: ModelPickerEntry) => number;
  disabled?: boolean;
  maxHeightClassName?: string;
  maxHeightStyle?: { maxHeight?: number; height?: number };
  sectionHeaderClassName?: string;
  sheetCaptions?: boolean;
  rowClassName?: string;
  stickyHeaders?: boolean;
  sectionRail?: boolean;
  autoFocus?: boolean;
  onEscape?: () => void;
  isFavorite?: (entry: ModelPickerEntry) => boolean;
  onToggleFavorite?: (entry: ModelPickerEntry) => void;
  renderRowEnd?: (entry: ModelPickerEntry, state: { isHighlighted: boolean; isSelected: boolean }) => JSX.Element;
  onActiveKeyDown?: (event: ModelPickerKeyEvent, entry: ModelPickerEntry | undefined) => void;
  onActiveEntryChange?: (entry: ModelPickerEntry | undefined) => void;
  onVariantKey?: (event: ModelPickerKeyEvent, entry: ModelPickerEntry) => boolean;
  onReorderFavorite?: (active: ModelPickerEntry, over: ModelPickerEntry) => void;
  providerOrder?: string[];
  onReorderProvider?: (orderedProviderIDs: string[]) => void;
  reorderProviderTitle?: string;
  footerContent?: JSX.Element | ((activeEntry: ModelPickerEntry | undefined) => JSX.Element);
  renderVersion?: number;
  tooltipsEnabled?: boolean;
  sectionsState?: ModelPickerSectionsState;
  testID?: string;
};

const formatUsdCurrency = (value: number) =>
  new NumberFormat(currentIntlLocale(), { style: "currency", currency: "USD", maximumFractionDigits: 4, minimumFractionDigits: 2 }).format(value);

const formatCompactNumber = (value: number) =>
  new NumberFormat(currentIntlLocale(), { notation: "compact", compactDisplay: "short", maximumFractionDigits: 1, minimumFractionDigits: 0 }).format(value);

const getModelDisplayName = (model: ProviderModel) => getSharedModelDisplayName(model, undefined, { maxLength: 40 });

const formatModelContextTokens = (value?: number | null) => {
  if (value == null || Number.isNaN(value)) return "";
  if (value === 0) return "0";
  const formatted = formatCompactNumber(value);
  return formatted.endsWith(".0") ? formatted.slice(0, -2) : formatted;
};

const formatCost = (value?: number | null) => (value == null || !Number.isFinite(value) ? "—" : formatUsdCurrency(value));

const hasTooltipMetadata = (metadata?: ModelMetadata) =>
  Boolean(
    metadata &&
      (metadata.tool_call ||
        metadata.reasoning ||
        metadata.cost?.input !== undefined ||
        metadata.cost?.output !== undefined ||
        (metadata.modalities?.input?.length ?? 0) > 0 ||
        (metadata.modalities?.output?.length ?? 0) > 0),
  );

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function CardLine(props: { label?: string; value: string; testID?: string }) {
  return (
    <View testID={props.testID} class="flex-row items-center justify-between gap-3 text-muted-foreground">
      <Text class="text-[12.5px] leading-[18px] font-medium">{props.label ?? ""}</Text>
      <Text class="text-[12.5px] leading-[18px] text-foreground">{props.value}</Text>
    </View>
  );
}

export type ModelPickerCardBodyProps = {
  metadata?: ModelMetadata;
  providerName: string | null;
  labels: ModelPickerLabels;
  testID?: string;
};

export function ModelPickerCardBody(props: ModelPickerCardBodyProps) {
  return () => {
    const { metadata, providerName, labels, testID } = props;
    const inputModalities = metadata?.modalities?.input ?? [];
    const outputModalities = metadata?.modalities?.output ?? [];
    const capabilities = [metadata?.tool_call ? labels.capabilityToolCalling : null, metadata?.reasoning ? labels.capabilityReasoning : null].filter(Boolean);
    return (
      <View testID={testID} class="flex-col gap-2 text-start text-[12px] leading-[16px]">
        {providerName ? <CardLine testID={part(testID, "provider")} label={labels.provider} value={providerName} /> : null}
        {capabilities.length > 0 ? <CardLine testID={part(testID, "capabilities")} label={labels.capabilities} value={capabilities.join(", ")} /> : null}
        {inputModalities.length > 0 ? <CardLine testID={part(testID, "input")} label={labels.input} value={inputModalities.join(", ")} /> : null}
        {outputModalities.length > 0 ? <CardLine testID={part(testID, "output")} label={labels.output} value={outputModalities.join(", ")} /> : null}
        {metadata?.cost?.input !== undefined || metadata?.cost?.output !== undefined ? (
          <CardLine
            testID={part(testID, "cost")}
            label={labels.costPerMillion}
            value={`In ${formatCost(metadata?.cost?.input)} · Out ${formatCost(metadata?.cost?.output)}`}
          />
        ) : null}
      </View>
    );
  };
}

const LEADING_ACTION_SLOT = "leading-action";
const TRAILING_ACTION_SLOT = "trailing-action";
type ActionSlot = typeof LEADING_ACTION_SLOT | typeof TRAILING_ACTION_SLOT;
type NavigationItem = ModelPickerEntry | ActionSlot;

const isActionSlot = (item: NavigationItem | undefined): item is ActionSlot => item === LEADING_ACTION_SLOT || item === TRAILING_ACTION_SLOT;

const entryOf = (item: NavigationItem | undefined): ModelPickerEntry | undefined => (isActionSlot(item) ? undefined : item);

type SectionKind = "leading" | "fav" | "recent" | "provider";

type RowGroup = { key: string; label: string };

type PickerRow =
  | { kind: "not-selected"; key: string; group: null }
  | { kind: "no-results"; key: string; group: null }
  | { kind: "action"; key: string; group: null; slot: ActionSlot; navIndex: number }
  | { kind: "header"; key: string; group: RowGroup; sectionKey: string; spaced: boolean; collapsed: boolean; providerId?: string }
  | { kind: "model"; key: string; group: RowGroup | null; section: SectionKind; entry: ModelPickerEntry; navIndex: number; sectionIndex: number };

const STICKY_HEADER_OFFSET = 32;
const DEFAULT_MAX_HEIGHT = 400;
const LIST_FADE_SIZE = 12;
const CARD_DELAY = 450;
const ROW_TOOLTIP_OFFSET = 20;
const RAIL_TOOLTIP_EXTRA = 44;
const CARD_MAX_WIDTH = 320;
const DETAILS_REPEAT_GUARD = 700;
const DRAG_DISTANCE = 8;

const favoriteSortId = (entry: ModelPickerEntry) => `${entry.providerID}:${entry.modelID}`;

const rowTestID = (testID: string | undefined, row: PickerRow) => {
  if (!testID) return undefined;
  if (row.kind === "model") return `${testID}-row-${row.section}-${row.entry.providerID}-${row.entry.modelID}`;
  if (row.kind === "header") return `${testID}-header-${row.sectionKey.replace(":", "-")}`;
  return `${testID}-${row.key}`;
};

const move = <T,>(items: readonly T[], from: number, to: number) => {
  const next = items.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

export function ModelPickerList(props: ModelPickerListProps) {
  const storedSections = select(useModelPickerSectionsStore, (state) => state);
  const sections = (): ModelPickerSectionsState => props.sectionsState ?? storedSections();
  const active = signal(0);
  const focused = signal(false);
  const scrolled = signal(0);
  const firstVisibleRow = signal(0);
  const listPanel = signal<ViewRef | null>(null);
  const cardPlacement = signal<{ side: "left" | "right"; offset: number } | null>(null);
  const draggingId = signal<string | null>(null);
  const dragOffset = signal(0);
  const listRef = signal<ListRef | undefined>(undefined);
  const hoveringList = signal(false);
  let searchInput: InputRef | undefined;
  let keyboardOwnsSelection = true;
  let lastMousePosition: { x: number; y: number } | null = null;
  let suppressClick = false;
  let detailsOpenedAt = -DETAILS_REPEAT_GUARD;
  let revealedRequest: string | null = null;
  let bindings: (() => void)[] = [];

  const searching = () => props.searchQuery.trim().length > 0;
  const selectedProviderKey = () => (props.selectedModel ? `provider:${props.selectedModel.providerID}` : null);
  const isSectionCollapsed = (key: string) => {
    const collapsedRecord = sections().collapsedSections;
    const startsCollapsed = props.providersStartCollapsed === true && key.startsWith("provider:");
    if (startsCollapsed && searching()) return false;
    if (collapsedRecord[key]) return true;
    return startsCollapsed && !collapsedRecord[`open:${key}`] && key !== selectedProviderKey();
  };
  const toggleSection = (key: string) => {
    if (props.providersStartCollapsed && key.startsWith("provider:")) sections().setSectionCollapsed(key, !isSectionCollapsed(key));
    else sections().toggleSection(key);
  };

  const getModelMetadata = () => {
    useConfigStore((state) => state.modelsMetadata);
    useConfigStore((state) => state.providers);
    return useConfigStore((state) => state.getModelMetadata);
  };
  const metadataOf = (entry: ModelPickerEntry) => mergeModelMetadataWithLiveModel(entry.providerID, entry.model, getModelMetadata()(entry.providerID, entry.modelID));

  const isModelAllowed = () => {
    const space = props.space;
    const caller = props.isModelAllowed;
    return space ? (providerID: string, modelID: string) => space.allows(providerID) && (caller?.(providerID, modelID) ?? true) : caller;
  };
  const trailingAction = () => (props.space?.giveAccess ? { ...props.space.giveAccess, icon: <Icon name="key" class="h-3.5 w-3.5 shrink-0" /> } : null);
  const providerById = () => new Map(props.providers.map((provider) => [provider.id, provider]));
  const variantLevelsOf = (entry: ModelPickerEntry) => {
    const listed = providerById().get(entry.providerID)?.models?.find((candidate) => candidate.id === entry.modelID);
    // SAFETY: catalog models carry OpenCode's variants shape (array of { id } or record keyed by id).
    return listModelVariantIds((listed as { variants?: ModelVariantSource } | undefined)?.variants);
  };

  const model = computed(() => {
    const allowedProviderSet = props.allowedProviderIds ? new Set(props.allowedProviderIds) : null;
    const allowed = isModelAllowed();
    const hiddenKeys = new Set((props.hiddenModels ?? []).map((hidden) => `${hidden.providerID}:${hidden.modelID}`));
    const isHidden = (providerID: string, modelID: string) => hiddenKeys.has(`${providerID}:${modelID}`);
    const byId = providerById();
    const query = props.searchQuery;
    const matchesQuery = (modelName: string, providerName: string, modelID?: string) => matchesRankQuery([modelName, modelID, providerName], query);
    const keep = ({ model: entryModel, providerID, modelID }: ModelPickerEntry) => {
      if (allowedProviderSet && !allowedProviderSet.has(providerID)) return false;
      if (allowed && !allowed(providerID, modelID)) return false;
      if (isHidden(providerID, modelID)) return false;
      return matchesQuery(getModelDisplayName(entryModel), byId.get(providerID)?.name || providerID, modelID);
    };
    const favoriteIds = new Set(props.favoriteModels.map(favoriteSortId));
    const filteredFavorites = props.favoriteModels.filter(keep);
    const filteredRecents = props.recentModels.filter((entry) => !favoriteIds.has(favoriteSortId(entry)) && keep(entry));

    const order = props.providerOrder;
    let orderedProviders = props.providers;
    if (order && order.length > 0) {
      const rank = new Map(order.map((id, index) => [id, index] as const));
      const ranked = props.providers.filter((provider) => rank.has(provider.id)).sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
      orderedProviders = [...ranked, ...props.providers.filter((provider) => !rank.has(provider.id))];
    }
    const filteredProviders = orderedProviders
      .filter((provider) => !allowedProviderSet || allowedProviderSet.has(provider.id))
      .map((provider) => {
        const models = Array.isArray(provider.models) ? provider.models : [];
        const filteredModels = models.filter((candidate) => {
          const modelID = Object(candidate.id) instanceof String ? String(candidate.id) : "";
          if (!modelID || isHidden(provider.id, modelID)) return false;
          if (allowed && !allowed(provider.id, modelID)) return false;
          return matchesQuery(getModelDisplayName(candidate), provider.name || provider.id, modelID);
        });
        return { ...provider, models: filteredModels };
      })
      .filter((provider) => provider.models.length > 0);

    const leading = props.leadingEntry ?? null;
    const visibleLeadingEntry =
      !leading || props.space?.allows(leading.providerID) === false
        ? null
        : matchesQuery(getModelDisplayName(leading.model), leading.providerID, leading.modelID)
          ? leading
          : null;
    const showLeadingAction = Boolean(props.leadingAction) && !query.trim();
    const favoriteSortingEnabled = Boolean(props.onReorderFavorite) && !query.trim() && filteredFavorites.length > 1;
    const providerSortingEnabled = Boolean(props.onReorderProvider) && !query.trim() && !allowedProviderSet && filteredProviders.length > 1;
    const draggingProvider = draggingId()?.startsWith("provider:") ?? false;
    const trailing = trailingAction();

    const rows: PickerRow[] = [];
    const navigation: NavigationItem[] = [];
    const navToRow: number[] = [];
    const pushModel = (key: string, group: RowGroup | null, section: SectionKind, entry: ModelPickerEntry, sectionIndex: number) => {
      navToRow.push(rows.length);
      rows.push({ kind: "model", key, group, section, entry, navIndex: navigation.length, sectionIndex });
      navigation.push(entry);
    };
    if (props.includeNotSelected) rows.push({ kind: "not-selected", key: "not-selected", group: null });
    const hasModels = Boolean(visibleLeadingEntry) || filteredFavorites.length > 0 || filteredRecents.length > 0 || filteredProviders.length > 0;
    if (!hasModels) rows.push({ kind: "no-results", key: "no-results", group: null });
    if (visibleLeadingEntry) pushModel(`leading-${visibleLeadingEntry.providerID}-${visibleLeadingEntry.modelID}`, null, "leading", visibleLeadingEntry, 0);
    if (props.leadingAction && showLeadingAction) {
      navToRow.push(rows.length);
      rows.push({ kind: "action", key: "leading-action", group: null, slot: LEADING_ACTION_SLOT, navIndex: navigation.length });
      navigation.push(LEADING_ACTION_SLOT);
    }
    const pushSection = (sectionKey: string, label: string, section: SectionKind, entries: ModelPickerEntry[], collapsed: boolean, providerId?: string) => {
      const group = { key: sectionKey, label };
      rows.push({ kind: "header", key: `header:${sectionKey}`, group, sectionKey, spaced: rows.length > 0, collapsed, providerId });
      if (collapsed) return;
      entries.forEach((entry, index) => pushModel(`${section}-${entry.providerID}-${entry.modelID}`, group, section, entry, index));
    };
    if (filteredFavorites.length > 0) pushSection("favorites", props.labels.favorites, "fav", filteredFavorites, isSectionCollapsed("favorites"));
    if (filteredRecents.length > 0) pushSection("recent", props.labels.recent, "recent", filteredRecents, isSectionCollapsed("recent"));
    for (const provider of filteredProviders) {
      const sectionKey = `provider:${provider.id}`;
      const collapsed = draggingProvider || isSectionCollapsed(sectionKey);
      const entries = provider.models.map((candidate) => ({ model: candidate, providerID: provider.id, modelID: String(candidate.id) }));
      pushSection(sectionKey, provider.name || provider.id, "provider", entries, collapsed, provider.id);
    }
    if (trailing) {
      navToRow.push(rows.length);
      rows.push({ kind: "action", key: "trailing-action", group: null, slot: TRAILING_ACTION_SLOT, navIndex: navigation.length });
      navigation.push(TRAILING_ACTION_SLOT);
    }
    return {
      rows,
      navigation,
      navToRow,
      filteredFavorites,
      orderedProviders,
      visibleLeadingEntry,
      favoriteSortingEnabled,
      providerSortingEnabled,
      headerProviderSortingEnabled: providerSortingEnabled && props.sectionRail !== true,
    };
  });

  const maxHeight = () => props.maxHeightStyle?.maxHeight ?? props.maxHeightStyle?.height ?? DEFAULT_MAX_HEIGHT;
  const listHeight = () => Math.min(rowsHeight(model().rows), maxHeight());
  // React's list fades its edges over 12px (`scrollShadowSize={12}`), a header pinned to the top replaces the top fade.
  const listFade = () => {
    const viewport = listHeight();
    const edges = scrollEdges({ at: scrolled(), content: rowsHeight(model().rows), viewport }, 0);
    return fadeMask(props.stickyHeaders === false ? edges : { ...edges, before: false }, LIST_FADE_SIZE, "vertical", viewport);
  };

  const selectedModelIndex = () => {
    const { navigation } = model();
    const selected = props.selectedModel;
    if (props.searchQuery.trim() || !selected) return 0;
    return navigation.findIndex((item) => {
      const entry = entryOf(item);
      return entry?.providerID === selected.providerID && entry.modelID === selected.modelID;
    });
  };

  const revealIndex = (navIndex: number) => {
    const { rows, navToRow } = model();
    const rowIndex = navToRow[navIndex];
    const list = listRef();
    if (rowIndex === undefined || !list) return;
    const covered = props.stickyHeaders !== false ? STICKY_HEADER_OFFSET : 0;
    const edge = rowReveal(rows, rowIndex, { offset: scrolled(), height: listHeight(), covered });
    if (edge) list.scrollToIndex({ index: rowIndex, viewPosition: edge === "start" ? 0 : 1, viewOffset: edge === "start" ? covered : 0, animated: false });
  };

  const selectIndex = (index: number) => {
    active.set(index);
    props.onActiveEntryChange?.(entryOf(model().navigation[index]));
  };

  effect(() => {
    const selectedIndex = selectedModelIndex();
    const initial = Math.max(0, selectedIndex);
    const request = `${props.searchQuery}\n${props.selectedModel?.providerID ?? ""}\n${props.selectedModel?.modelID ?? ""}`;
    active.set(initial);
    keyboardOwnsSelection = true;
    lastMousePosition = null;
    props.onActiveEntryChange?.(entryOf(model().navigation[initial]));
    if (revealedRequest === request || selectedIndex < 0) return;
    revealedRequest = request;
    queueMicrotask(() => untracked(() => revealIndex(selectedIndex)));
  });
  effect(() => {
    maxHeight();
    queueMicrotask(() => untracked(() => revealIndex(active())));
  });

  const moveSelection = (direction: 1 | -1) => {
    const total = model().navigation.length;
    if (total === 0) return;
    keyboardOwnsSelection = true;
    lastMousePosition = null;
    const nextIndex = (active() + direction + total) % total;
    selectIndex(nextIndex);
    pinned.set(null);
    revealIndex(nextIndex);
  };

  effect(() => {
    active();
    cardPlacement.set(null);
    if (props.tooltipsEnabled === false) return;
    const panel = listPanel();
    if (!panel) return;
    const width = windowSize().width;
    const rtl = direction() === "rtl";
    const hasRail = props.sectionRail === true;
    const offset = ROW_TOOLTIP_OFFSET + (hasRail ? RAIL_TOOLTIP_EXTRA : 0);
    const rightOffset = rtl ? offset : ROW_TOOLTIP_OFFSET;
    const leftOffset = rtl ? ROW_TOOLTIP_OFFSET : offset;
    let current = true;
    const timer = setTimeout(() => {
      void panel.measure().then((rect) => {
        if (!current || !rect || rect.bounds.size.width <= 0) return;
        const left = rect.pagePosition.x;
        const rightRoom = width - left - rect.bounds.size.width;
        // The offsets count from the row, and the extra one only spans the rail inside the panel.
        if (rightRoom >= CARD_MAX_WIDTH + ROW_TOOLTIP_OFFSET) cardPlacement.set({ side: "right", offset: rightOffset });
        else if (left >= CARD_MAX_WIDTH + ROW_TOOLTIP_OFFSET) cardPlacement.set({ side: "left", offset: leftOffset });
      }).catch(() => {});
    }, CARD_DELAY);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  });

  const activateActive = () => {
    if (props.disabled) return;
    const item = model().navigation[active()];
    if (item === LEADING_ACTION_SLOT) props.leadingAction?.onSelect();
    else if (item === TRAILING_ACTION_SLOT) trailingAction()?.onSelect();
    else if (item) props.onSelect(item);
  };

  const handleKey = (key: "ArrowDown" | "ArrowUp" | "ArrowLeft" | "ArrowRight" | "Enter" | "Escape") => {
    const activeEntry = entryOf(model().navigation[active()]);
    const event = modelPickerKeyEvent(key);
    if ((key === "ArrowLeft" || key === "ArrowRight") && activeEntry && props.onVariantKey?.(event, activeEntry)) return;
    props.onActiveKeyDown?.(event, activeEntry);
    if (event.defaultPrevented) return;
    if (key === "ArrowDown") moveSelection(1);
    else if (key === "ArrowUp") moveSelection(-1);
    else if (key === "Enter") activateActive();
    else if (key === "Escape") props.onEscape?.();
  };

  const release = () => {
    focused.set(false);
    bindings.splice(0).forEach((remove) => remove());
  };
  cleanup(release);
  const bind = () => {
    focused.set(true);
    if (bindings.length) return;
    const options = { when: "always", forFocus: true, overFocused: true, repeat: true } as const;
    bindings.push(
      keymap.bind(
        {
          down: () => handleKey("ArrowDown"),
          up: () => handleKey("ArrowUp"),
          "ctrl+n": () => moveSelection(1),
          "ctrl+p": () => moveSelection(-1),
          enter: () => handleKey("Enter"),
          escape: () => handleKey("Escape"),
        },
        options,
      ),
    );
  };
  effect(() => {
    if (!focused() || !props.onVariantKey) return;
    const activeEntry = entryOf(model().navigation[active()]);
    if (!activeEntry || variantLevelsOf(activeEntry).length === 0) return;
    return keymap.bind({ left: () => handleKey("ArrowLeft"), right: () => handleKey("ArrowRight") }, { when: "always", forFocus: true, overFocused: true, repeat: true });
  });

  const highlightOnPointer = (event: MouseEvent, navIndex: number) => {
    const next = { x: event.pagePosition.x, y: event.pagePosition.y };
    const previous = lastMousePosition;
    const moved = !previous || previous.x !== next.x || previous.y !== next.y;
    lastMousePosition = next;
    if (keyboardOwnsSelection && !previous) return;
    if (keyboardOwnsSelection && !moved) return;
    if (keyboardOwnsSelection && moved) keyboardOwnsSelection = false;
    if (active() !== navIndex) selectIndex(navIndex);
  };

  const openDetails = (entry: ModelPickerEntry) => {
    if (!props.onEntryDetails || Date.now() - detailsOpenedAt < DETAILS_REPEAT_GUARD) return;
    detailsOpenedAt = Date.now();
    props.onEntryDetails(entry);
  };

  const finishDrag = (commit: () => void) => {
    commit();
    draggingId.set(null);
    dragOffset.set(0);
    suppressClick = true;
    setTimeout(() => {
      suppressClick = false;
    }, 0);
  };

  const reorderProviderIds = (fromId: string, toId: string) => {
    if (!props.onReorderProvider) return;
    const ids = model().orderedProviders.map((provider) => provider.id);
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);
    if (from !== -1 && to !== -1 && from !== to) props.onReorderProvider(move(ids, from, to));
  };

  const favoritePan = (row: Extract<PickerRow, { kind: "model" }>) =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => Math.hypot(gesture.dx, gesture.dy) >= DRAG_DISTANCE,
      onPanResponderGrant: () => draggingId.set(favoriteSortId(row.entry)),
      onPanResponderMove: (_event, gesture) => dragOffset.set(gesture.dy),
      onPanResponderRelease: (_event, gesture) =>
        finishDrag(() => {
          const favorites = model().filteredFavorites;
          const target = Math.min(favorites.length - 1, Math.max(0, row.sectionIndex + Math.round(gesture.dy / ROW_HEIGHTS.model)));
          const over = favorites[target];
          if (over && target !== row.sectionIndex) props.onReorderFavorite?.(row.entry, over);
        }),
      onPanResponderTerminate: () => finishDrag(() => {}),
    });

  const providerPan = (providerId: string) =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gesture) => Math.hypot(gesture.dx, gesture.dy) >= DRAG_DISTANCE,
      onPanResponderGrant: () => draggingId.set(`provider:${providerId}`),
      onPanResponderMove: (_event, gesture) => dragOffset.set(gesture.dy),
      onPanResponderRelease: (_event, gesture) =>
        finishDrag(() => {
          const headers = model().rows.filter((candidate): candidate is Extract<PickerRow, { kind: "header" }> => candidate.kind === "header" && candidate.providerId !== undefined);
          const from = headers.findIndex((header) => header.providerId === providerId);
          const target = Math.min(headers.length - 1, Math.max(0, from + Math.round(gesture.dy / ROW_HEIGHTS["header-spaced"])));
          const over = headers[target]?.providerId;
          if (over) reorderProviderIds(providerId, over);
        }),
      onPanResponderTerminate: () => finishDrag(() => {}),
    });

  const captionClass = () =>
    props.sheetCaptions ? "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold uppercase tracking-wider" : "text-[12.5px] leading-[18px] font-medium";
  const headerClass = () => cx("text-muted-foreground flex-row items-center gap-2 px-2 py-1.5", captionClass(), props.sheetCaptions && "max-[1025px]:pointer-coarse:min-h-9", props.sectionHeaderClassName);

  const rowHighlightClass = (isHighlighted: boolean) =>
    cx(
      "w-full flex-row items-center gap-2 rounded-md px-2 py-1.5 text-start pointer-coarse:min-h-11",
      props.sheetCaptions ? "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]" : "text-[12.5px] leading-[18px]",
      !props.disabled && (isHighlighted
        ? "bg-oc-selected text-interactive-selection-foreground"
        : "hover:bg-interactive-hover/50"),
      props.disabled && "opacity-60",
      props.rowClassName,
    );

  const renderSectionIdentity = (sectionKey: string, testID?: string): JSX.Element => {
    if (sectionKey === "favorites") {
      return (
        <>
          <Icon name="star-fill" class="h-4 w-4 shrink-0 text-primary" />
          <Text testID={part(testID, "label")} class="min-w-0 shrink truncate">
            {props.labels.favorites}
          </Text>
        </>
      );
    }
    if (sectionKey === "recent") {
      return (
        <>
          <Icon name="time" class="h-4 w-4 shrink-0" />
          <Text testID={part(testID, "label")} class="min-w-0 shrink truncate">
            {props.labels.recent}
          </Text>
        </>
      );
    }
    const providerId = sectionKey.startsWith("provider:") ? sectionKey.slice("provider:".length) : "";
    const provider = providerById().get(providerId);
    if (!provider) return null;
    return (
      <>
        <ProviderLogo providerId={providerId} alt="" class="h-4 w-4 shrink-0" />
        <Text testID={part(testID, "label")} class="min-w-0 shrink truncate">
          {provider.name || provider.id}
        </Text>
      </>
    );
  };

  const renderChevron = (collapsed: boolean) => (
    <View class={cx("ms-auto size-4 shrink-0 items-center justify-center text-muted-foreground", !collapsed && "opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100")}>
      <Icon name={collapsed ? "arrow-right-s" : "arrow-down-s"} class="size-4" />
    </View>
  );

  const renderHeader = (row: Extract<PickerRow, { kind: "header" }>) => {
    const testID = rowTestID(props.testID, row);
    const collapsed = isSectionCollapsed(row.sectionKey);
    const sortable = row.providerId !== undefined && model().headerProviderSortingEnabled && !props.disabled;
    const dragging = sortable && draggingId() === `provider:${row.providerId}`;
    const pan = sortable && row.providerId !== undefined ? providerPan(row.providerId) : null;
    return (
      <View
        testID={testID}
        role="button"
        accessibilityLabel={row.group.label}
        accessibilityState={{ expanded: !collapsed }}
        tooltip={sortable && props.reorderProviderTitle ? <TooltipContent>{props.reorderProviderTitle}</TooltipContent> : undefined}
        onPress={() => {
          if (suppressClick) return;
          toggleSection(row.sectionKey);
        }}
        class={cx(headerClass(), "group w-full text-start")}
        style={dragging ? { transform: [{ translateY: dragOffset() }], opacity: 0.6 } : undefined}
        {...(pan ? pan.panHandlers : {})}
      >
        {renderSectionIdentity(row.sectionKey, testID)}
        {renderChevron(collapsed)}
      </View>
    );
  };

  const renderAction = (action: { label: string; icon: JSX.Element; onSelect: () => void }, row: Extract<PickerRow, { kind: "action" }>) => {
    const highlighted = active() === row.navIndex;
    return (
      <View
        testID={rowTestID(props.testID, row)}
        role="option"
        accessibilityLabel={action.label}
        accessibilityState={{ selected: false, disabled: props.disabled === true }}
        onPress={() => {
          if (!props.disabled) action.onSelect();
        }}
        onMouseEnter={(event) => highlightOnPointer(event, row.navIndex)}
        onMouseMove={(event) => highlightOnPointer(event, row.navIndex)}
        class={rowHighlightClass(highlighted)}
      >
        <View class="min-w-0 flex-1 flex-row items-center gap-1.5">
          {action.icon}
          <Text class="min-w-0 shrink truncate font-medium">{action.label}</Text>
        </View>
      </View>
    );
  };

  const renderCard = (entry: ModelPickerEntry, metadata: ModelMetadata | undefined, testID: string | undefined) => {
    const providerName = entry === model().visibleLeadingEntry ? null : providerById().get(entry.providerID)?.name || entry.providerID;
    const placement = cardPlacement();
    if (!placement || (!providerName && !hasTooltipMetadata(metadata))) return undefined;
    return (
      <TooltipContent
        surface="card"
        side={placement.side}
        align="start"
        sideOffset={placement.offset}
        delay={0}
        open
        class="max-w-xs text-start transition-none"
      >
        <ModelPickerCardBody testID={part(testID, "card")} metadata={metadata} providerName={providerName} labels={props.labels} />
      </TooltipContent>
    );
  };

  const renderModelRow = (row: Extract<PickerRow, { kind: "model" }>) => {
    const { entry, section, navIndex } = row;
    const testID = rowTestID(props.testID, row);
    const isHighlighted = active() === navIndex;
    const showProviderLogo = section === "fav" || section === "recent";
    const metadata = metadataOf(entry);
    const contextTokens = formatModelContextTokens(metadata?.limit?.context);
    const count = props.selectionCount?.(entry) ?? 0;
    const isSelected = props.selectedModel?.providerID === entry.providerID && props.selectedModel.modelID === entry.modelID;
    const favorite = props.isFavorite?.(entry) ?? false;
    const providerName = section === "leading" ? null : providerById().get(entry.providerID)?.name || entry.providerID;
    const name = getModelDisplayName(entry.model);
    const rowEnd = props.renderRowEnd?.(entry, { isHighlighted, isSelected });
    const sortable = section === "fav" && model().favoriteSortingEnabled && !props.disabled;
    const dragging = sortable && draggingId() === favoriteSortId(entry);
    const pan = sortable ? favoritePan(row) : null;
    const accessibleName = [name, showProviderLogo ? providerName : null, contextTokens || null, count > 0 ? `x${count}` : null].filter(Boolean).join(" ");
    const metaTone = isHighlighted && !props.disabled ? "text-interactive-selection-foreground/70" : "text-muted-foreground";
    return (
      <View
        testID={testID}
        role="option"
        accessibilityLabel={accessibleName}
        accessibilityState={{ selected: isSelected, disabled: props.disabled === true }}
        onPress={() => {
          if (suppressClick || props.disabled) return;
          props.onSelect(entry);
        }}
        onLongPress={props.onEntryDetails ? () => openDetails(entry) : undefined}
        onContextMenu={props.onEntryDetails ? () => openDetails(entry) : undefined}
        onMouseEnter={(event) => highlightOnPointer(event, navIndex)}
        onMouseMove={(event) => highlightOnPointer(event, navIndex)}
        tooltip={isHighlighted && model().navigation.some((item) => !isActionSlot(item)) ? renderCard(entry, metadata, testID) : undefined}
        class={cx(rowHighlightClass(isHighlighted), "group")}
        style={dragging ? { transform: [{ translateY: dragOffset() }], opacity: 0.6 } : undefined}
        {...(pan ? pan.panHandlers : {})}
      >
        <View class="min-w-0 flex-1 flex-row items-center gap-1.5">
          {section === "leading" ? <Icon name="openchamber" class="h-3.5 w-3.5 shrink-0" /> : null}
          {showProviderLogo ? <ProviderLogo providerId={entry.providerID} alt="" class="h-3.5 w-3.5 shrink-0" /> : null}
          <Text testID={part(testID, "name")} class="min-w-0 shrink truncate font-medium">
            {name}
          </Text>
          {contextTokens ? (
            <Text testID={part(testID, "context")} class={cx("shrink-0 text-[12px] leading-[17px]", props.sheetCaptions && "max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]", metaTone)}>
              {contextTokens}
            </Text>
          ) : null}
        </View>
        {count > 0 ? (
          <Text testID={part(testID, "count")} class={cx("shrink-0 text-[12px] leading-[17px]", props.sheetCaptions && "max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]", metaTone)}>
            {`x${count}`}
          </Text>
        ) : null}
        {rowEnd ? <View class="flex-row">{rowEnd}</View> : null}
        {isSelected ? <Icon testID={part(testID, "check")} name="check" class="h-4 w-4 shrink-0" /> : null}
        {props.onToggleFavorite && section !== "leading" ? (
          <View
            testID={part(testID, "favorite")}
            role="button"
            accessibilityLabel={favorite ? props.labels.unfavorite : props.labels.favorite}
            tooltip={<TooltipContent>{(favorite ? props.labels.unfavorite : props.labels.favorite) ?? ""}</TooltipContent>}
            disabled={props.disabled}
            onPress={() => props.onToggleFavorite?.(entry)}
            class={cx(
              "h-4 w-4 shrink-0 items-center justify-center transition-transform duration-100 ease-[cubic-bezier(0.25,0.1,0.25,1)] hover:text-primary/80 active:scale-95",
              favorite ? "text-primary" : "text-muted-foreground",
              !favorite && !isHighlighted && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
              props.onEntryDetails && "pointer-coarse:hidden",
            )}
          >
            <Icon name={favorite ? "star-fill" : "star"} class="h-3.5 w-3.5" />
          </View>
        ) : null}
      </View>
    );
  };

  const renderRow = (row: PickerRow): JSX.Element => {
    switch (row.kind) {
      case "not-selected":
        return (
          <View
            testID={rowTestID(props.testID, row)}
            role="button"
            accessibilityLabel={props.labels.notSelected}
            onPress={() => props.onSelectNone?.()}
            class="w-full flex-row items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] leading-[18px] text-muted-foreground hover:bg-interactive-hover/50"
          >
            <Icon name="close" class="h-3.5 w-3.5" />
            <Text>{props.labels.notSelected ?? ""}</Text>
            {!props.selectedModel ? <Icon name="check" class="ms-auto h-4 w-4" /> : null}
          </View>
        );
      case "no-results":
        return (
          <Text testID={rowTestID(props.testID, row)} class="px-2 py-4 text-center text-[12.5px] leading-[18px] text-muted-foreground">
            {(!searching() && props.space?.noResults) || props.labels.noResults}
          </Text>
        );
      case "action": {
        const action = row.slot === LEADING_ACTION_SLOT ? props.leadingAction : trailingAction();
        return action ? renderAction(action, row) : null;
      }
      case "header":
        return renderHeader(row);
      case "model":
        return renderModelRow(row);
    }
  };

  function Cell(cellProps: { item: () => PickerRow }) {
    return () => {
      const row = cellProps.item();
      return <View class={cx("w-full", rowSizeKind(row) === "header-spaced" && "pt-2")}>{renderRow(row)}</View>;
    };
  }

  const stuckSectionKey = () => {
    const { rows } = model();
    if (props.stickyHeaders === false && props.sectionRail !== true) return null;
    for (let index = Math.min(firstVisibleRow(), rows.length - 1); index >= 0; index -= 1) {
      const row = rows[index];
      if (row?.kind === "header") return row.sectionKey;
    }
    if (props.includeNotSelected) return null;
    const first = rows.find((row) => row.kind === "header");
    return first?.kind === "header" ? first.sectionKey : null;
  };

  const pinned = signal<{ key: string; query: string } | null>(null);
  const railSections = (): ModelPickerRailSection[] => {
    if (props.sectionRail !== true) return [];
    const list: ModelPickerRailSection[] = [];
    model().rows.forEach((row, rowIndex) => {
      if (row.kind === "header") list.push({ sectionKey: row.sectionKey, label: row.group.label, rowIndex, providerId: row.providerId });
    });
    return list;
  };
  const activeSectionKey = () => {
    const pin = pinned();
    return pin && pin.query === props.searchQuery && railSections().some((section) => section.sectionKey === pin.key) ? pin.key : stuckSectionKey();
  };
  const jumpToSection = (sectionKey: string) => {
    const target = railSections().find((section) => section.sectionKey === sectionKey);
    if (!target) return;
    if (isSectionCollapsed(sectionKey)) toggleSection(sectionKey);
    pinned.set({ key: sectionKey, query: props.searchQuery });
    listRef()?.scrollToIndex({ index: target.rowIndex, viewPosition: 0, animated: false });
    const { rows } = model();
    for (let index = target.rowIndex + 1; index < rows.length; index += 1) {
      const row = rows[index];
      if (!row || row.kind === "header") break;
      if (row.kind === "model") {
        selectIndex(row.navIndex);
        break;
      }
    }
  };

  const footer = () => {
    const content = props.footerContent;
    const activeEntry = entryOf(model().navigation[active()]);
    if (content instanceof Function) return content(activeEntry);
    return content ?? <Text>{props.labels.keyboardHint}</Text>;
  };

  const list = () => (
    <View
      class="relative min-h-0 min-w-0 flex-1 overflow-hidden pe-[6px]"
      onWheel={() => pinned.set(null)}
      onMouseEnter={props.overlayScrollbar ? () => hoveringList.set(true) : undefined}
      onMouseLeave={props.overlayScrollbar ? () => hoveringList.set(false) : undefined}
    >
      {/* React's listbox is the list's content above the scrolling edge (the faded viewport scrolls it),
          so the box is the rows' total height and the scroll view inside it owns the viewport. */}
      <View testID={part(props.testID, "list")} role="listbox" accessibilityLabel={props.labels.list} class="relative w-full" style={{ height: rowsHeight(model().rows) }}>
        <List
          each={model().rows}
          keyExtractor={(row) => row.key}
          estimatedItemSize={ROW_HEIGHTS.model}
          ref={listRef.set}
          onScroll={(event) => scrolled.set(event.offset.y)}
          onScrollDragStart={() => pinned.set(null)}
          onViewableItemsChange={({ viewableItems }) => {
            const indexes = viewableItems.map((token) => token.index ?? -1).filter((index) => index >= 0);
            firstVisibleRow.set(indexes.length > 0 ? Math.min(...indexes) : 0);
          }}
          scrollbar={props.overlayScrollbar ? false : undefined}
          contentClass="px-1"
          class="w-full"
          style={{ height: listHeight(), maskImage: listFade() }}
        >
          {(item) => <Cell item={item} />}
        </List>
      </View>
      {props.overlayScrollbar ? (
        <Scrollbar
          scroll={listRef()}
          mode={hoveringList() || alwaysShowScrollbars() ? "always" : "scrolling"}
          motion={{ idle: 1000, enter: 200, exit: 200 }}
          minThumbLength={32}
          class="absolute inset-y-2 end-0 z-30 w-2.5"
          thumbClass="self-center w-1 rounded-full bg-oc-scrollbar-thumb opacity-80 hover:w-1.5 hover:bg-oc-scrollbar-thumb-hover hover:opacity-100 active:w-1.5 active:bg-oc-scrollbar-thumb-hover active:opacity-100"
          thumbTestID={part(props.testID, "scroll-thumb")}
          onMouseUp={(event) => {
            if (event.button === "left") searchInput?.focus();
          }}
        />
      ) : null}
      {props.stickyHeaders !== false && scrolled() > 1 && stuckSectionKey() ? (
        <View
          testID={part(props.testID, "sticky")}
          accessibilityElementsHidden
          focusable={false}
          onPress={() => {
            const key = stuckSectionKey();
            if (key) toggleSection(key);
          }}
          class={cx("absolute inset-x-0 top-0 z-30 flex-row items-center gap-2 bg-surface-elevated px-3 py-1.5 text-start text-muted-foreground", captionClass())}
        >
          {renderSectionIdentity(stuckSectionKey() ?? "", part(props.testID, "sticky"))}
        </View>
      ) : null}
    </View>
  );

  return () => (
    <View ref={listPanel.set} testID={props.testID}
      class={cx("w-full min-w-0 flex-col", props.clipCorners && "min-h-0 shrink overflow-hidden rounded-xl")}
      onFocusIn={bind} onFocusOut={release}>
      <View class="flex-row items-center gap-2 border-b border-oc-edge-muted px-2 py-1">
        <View class="relative min-w-0 flex-1 flex-row items-center">
          <Icon name="search" class="absolute start-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            testID={part(props.testID, "search")}
            inputRef={props.overlayScrollbar ? (node) => { searchInput = node; } : undefined}
            bare
            size="compact"
            value={props.searchQuery}
            onChange={(value) => props.onSearchQueryChange(value)}
            label={props.labels.searchPlaceholder}
            placeholder={props.labels.searchPlaceholder}
            autoFocus={props.autoFocus !== false}
            class="max-[1025px]:pointer-coarse:min-h-9 rounded-none ps-8 pe-0"
            inputClass={cx("text-[12.5px]", props.sheetCaptions && "max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]")}
          />
        </View>
        {props.searchAction ? (
          <View
            testID={part(props.testID, "search-action")}
            role="button"
            accessibilityLabel={props.searchAction.label}
            tooltip={<TooltipContent>{props.searchAction.label}</TooltipContent>}
            disabled={props.searchAction.disabled}
            onPress={() => props.searchAction?.onSelect()}
            class={cx(
              "min-w-0 flex-row items-center text-muted-foreground hover:text-foreground disabled:opacity-50",
              props.searchAction.iconOnly ? "size-8 max-[1025px]:pointer-coarse:size-9 shrink-0 justify-center" : "max-w-[45%] gap-1 pe-1 text-[12px] leading-[17px]",
            )}
          >
            <Icon name={props.searchAction.icon} class={cx("shrink-0", props.searchAction.iconOnly ? "size-4" : "size-3.5")} />
            {props.searchAction.iconOnly ? null : <Text class="min-w-0 shrink truncate">{props.searchAction.label}</Text>}
          </View>
        ) : null}
      </View>

      {props.sectionRail ? (
        <View class={cx("min-h-0 flex-row", props.maxHeightClassName)}>
          <ModelPickerSectionRail
            sections={railSections()}
            activeSectionKey={activeSectionKey()}
            ariaLabel={props.labels.list}
            onJump={jumpToSection}
            onReorderProvider={model().providerSortingEnabled && !props.disabled ? reorderProviderIds : undefined}
          />
          {list()}
        </View>
      ) : (
        list()
      )}

      {props.showKeyboardHints !== false ? (
        <View
          testID={part(props.testID, "footer")}
          class="border-t border-oc-edge-muted px-3 pt-1 pb-1.5 text-[12px] leading-[17px] text-muted-foreground pointer-coarse:hidden"
        >
          {footer()}
        </View>
      ) : null}
    </View>
  );
}
