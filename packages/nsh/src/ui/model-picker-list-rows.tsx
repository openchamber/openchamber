import { effect, signal, Text, View, type JSX, type ViewRef } from "nsh";

import type { ModelMetadata } from "@/types";

import { cx } from "./class-names";
import { Icon } from "./icon";
import { formatModelContextTokens, getModelDisplayName, hasTooltipMetadata, ModelPickerCardBody } from "./model-picker-card";
import type { ModelPickerListProps } from "./model-picker-list";
import { favoriteSortId, isActionSlot, LEADING_ACTION_SLOT, part, rowTestID, type ModelPickerEntry, type PickerRow } from "./model-picker-model";
import type { ModelPicker } from "./model-picker-state";
import { ProviderLogo } from "./provider-logo";
import { TooltipContent } from "./tooltip";
import { holdHint } from "../web/page/open-hint";
import { inPage } from "../web/page/seam";

export function createPickerRows(picker: ModelPicker, props: ModelPickerListProps) {
  const {
    providerById, isSectionCollapsed, model, draggingId, providerPan, toggleSection, dragOffset, active, highlightOnPointer,
    cardPlacement, metadataOf, favoritePan, openDetails, searching, trailingAction,
  } = picker;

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
          if (picker.suppressClick) return;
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
    const view = signal<ViewRef | null>(null);
    if (isHighlighted && inPage()) effect(() => {
      const row = view();
      if (row && cardPlacement()) return holdHint(row);
    });
    const metaTone = isHighlighted && !props.disabled ? "text-interactive-selection-foreground/70" : "text-muted-foreground";
    return (
      <View
        ref={view.set}
        testID={testID}
        role="option"
        accessibilityLabel={accessibleName}
        accessibilityState={{ selected: isSelected, disabled: props.disabled === true }}
        onPress={() => {
          if (picker.suppressClick || props.disabled) return;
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

  return { renderRow, captionClass, renderSectionIdentity };
}

export type PickerRows = ReturnType<typeof createPickerRows>;
