import {
  cleanup,
  computed,
  effect,
  keymap,
  PanResponder,
  signal,
  untracked,
  windowSize,
  type InputRef,
  type ListRef,
  type MouseEvent,
  type ViewRef,
} from "nsh";

import { mergeModelMetadataWithLiveModel } from "@/lib/modelMetadata";
import { listModelVariantIds, type ModelVariantSource } from "@/lib/modelVariants";
import { matchesRankQuery } from "@/lib/search/fuzzySearch";
import { useConfigStore } from "@/stores/useConfigStore";
import { useModelPickerSectionsStore } from "@/stores/useModelPickerSectionsStore";

import { direction } from "../lib/i18n";
import { select } from "../state/bind";
import { Icon } from "./icon";
import { getModelDisplayName } from "./model-picker-card";
import { modelPickerKeyEvent } from "./model-picker-key";
import type { ModelPickerListProps } from "./model-picker-list";
import {
  CARD_DELAY,
  CARD_MAX_WIDTH,
  DEFAULT_MAX_HEIGHT,
  DETAILS_REPEAT_GUARD,
  DRAG_DISTANCE,
  entryOf,
  favoriteSortId,
  LEADING_ACTION_SLOT,
  LIST_FADE_SIZE,
  move,
  RAIL_TOOLTIP_EXTRA,
  ROW_TOOLTIP_OFFSET,
  STICKY_HEADER_OFFSET,
  TRAILING_ACTION_SLOT,
  type ModelPickerEntry,
  type ModelPickerSectionsState,
  type NavigationItem,
  type PickerRow,
  type RowGroup,
  type SectionKind,
} from "./model-picker-model";
import { ROW_HEIGHTS, rowReveal, rowsHeight } from "./model-picker-rows";
import { fadeMask, scrollEdges } from "./scroll-shadow";

export function createModelPicker(props: ModelPickerListProps) {
  const pinned = signal<{ key: string; query: string } | null>(null);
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

  return {
    providerById, isSectionCollapsed, model, draggingId, providerPan, toggleSection, dragOffset, active, highlightOnPointer,
    cardPlacement, metadataOf, favoritePan, openDetails, searching, trailingAction, firstVisibleRow, pinned, listRef, selectIndex,
    hoveringList, scrolled, listHeight, listFade, listPanel, bind, release, reorderProviderIds,
    get suppressClick() { return suppressClick; },
    set suppressClick(value: typeof suppressClick) { suppressClick = value; },
    get searchInput() { return searchInput; },
    set searchInput(value: typeof searchInput) { searchInput = value; },
  };
}

export type ModelPicker = ReturnType<typeof createModelPicker>;
