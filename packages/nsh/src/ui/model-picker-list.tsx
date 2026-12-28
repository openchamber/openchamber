import { List, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Scrollbar } from "nsh/base";
import type { ModelPickerRailSection } from "@/components/model-picker/useModelPickerSectionRail";
import type { SpaceModelPicker } from "@/lib/spaces/useSpaceModelPicker";

import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Input } from "./input/input";
import type { ModelPickerKeyEvent } from "./model-picker-key";
import { ROW_HEIGHTS, rowSizeKind, rowsHeight, stickyHeaderHeight } from "./model-picker-rows";
import { ModelPickerSectionRail } from "./model-picker-section-rail";
import { alwaysShowScrollbars } from "./overlay-scrollbar/overlay-scrollbar";
import { TooltipContent } from "./tooltip";
import type { ProviderModel, ModelPickerLabels, ModelPickerEntry, ModelPickerSectionsState, PickerRow } from "./model-picker-model";
import { part, entryOf } from "./model-picker-model";
import { createModelPicker } from "./model-picker-state";
import { createPickerRows } from "./model-picker-list-rows";

export type ModelPickerProvider = {
  id: string;
  name?: string;
  models?: ProviderModel[];
};

type HiddenModel = { providerID: string; modelID: string };

export type { ModelPickerKeyEvent } from "./model-picker-key";
export { ModelPickerCardBody } from "./model-picker-card";
export type { ModelPickerEntry, ModelPickerSectionsState } from "./model-picker-model";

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

export function ModelPickerList(props: ModelPickerListProps) {
  const picker = createModelPicker(props);
  const {
    isSectionCollapsed, model, toggleSection, active, firstVisibleRow, pinned, listRef, selectIndex, hoveringList, scrolled,
    listHeight, listFade, listPanel, bind, release, reorderProviderIds,
  } = picker;

  const pickerRows = createPickerRows(picker, props);
  const { renderRow, captionClass, renderSectionIdentity } = pickerRows;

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
          estimatedItemSize={ROW_HEIGHTS.model()}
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
            if (event.button === "left") picker.searchInput?.focus();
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
          class={cx("absolute inset-x-0 top-0 z-30 cursor-pointer flex-row items-center gap-2 bg-surface-elevated px-3 py-1.5 text-start text-muted-foreground", captionClass())}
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
            inputRef={props.overlayScrollbar ? (node) => { picker.searchInput = node; } : undefined}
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
