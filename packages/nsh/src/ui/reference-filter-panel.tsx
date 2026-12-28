import { cleanup, computed, effect, keymap, List, signal, Text, View, windowSize } from "nsh";
import type { JSX, ListRef, ViewRef } from "nsh";
import { Input } from "nsh/base";
import { rankByQuery } from "@/lib/search/fuzzySearch";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { DropdownTriggerEdges, dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSearch, MobileSheetSection } from "./mobile-sheet-list/mobile-sheet-list";
import { scaled, textLine } from "./root-size";
import { TooltipContent } from "./tooltip";
import type { ReferenceFilterLabelSection, ReferenceFilterLabelChoices, Ids } from "./reference-filter-model";
import { ProviderLabelSection, LocalLabelSection, LiveProviderLabels } from "./reference-filter-labels";

export type { ReferenceFilterLabelSection, ReferenceFilterLabelChoices } from "./reference-filter-model";

export type ReferenceFilterGroup = {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onSelect: (value: string) => void;
  taken: boolean;
  searchable?: boolean;
};

export type ReferenceFilterPanelProps = {
  title: string;
  summary: string;
  groups: readonly ReferenceFilterGroup[];
  labelSection?: ReferenceFilterLabelSection | null;
  appearance: "full" | "icon";
  mobile?: boolean;
  ariaLabel?: string;
  triggerTitle?: string;
  onClearAll?: () => void;
  positionerClassName?: string;
  providerLabelChoices?: ReferenceFilterLabelChoices;
  readProviderLabels?: boolean;
  maxFilterLabels?: number;
  defaultOpen?: boolean;
  testID?: string;
};
type FilterOption = ReferenceFilterGroup["options"][number];
const DEFAULT_MAX_FILTER_LABELS = 20;
const desktopSavedFilterRow = () => scaled(12) + textLine(18);
const mobileSavedFilterRow = () => scaled(31);
const touchSavedFilterRow = () => scaled(44);
const SAVED_FILTER_LIST_MAX = 192;
const PRESSED_CLASS =
  "bg-interactive-selection text-interactive-selection-foreground hover:bg-interactive-selection hover:text-interactive-selection-foreground active:bg-interactive-selection";

const savedFilterListHeight = (count: number, rowHeight: number) => Math.min(scaled(SAVED_FILTER_LIST_MAX), scaled(8) + count * rowHeight);

function savedFilters(group: ReferenceFilterGroup, query: string) {
  const named = group.options.filter((option) => option.value !== "");
  const all = group.options.filter((option) => option.value === "");
  const shown = query.trim() ? rankByQuery(named, query, (option) => [option.label]) : named;
  return { all, shown };
}

function SavedFilterCheck(props: { selected: boolean }) {
  return () => (
    <View class="size-4 shrink-0 items-center justify-center">
      {props.selected ? <Icon name="check" class="size-3.5" /> : null}
    </View>
  );
}

function DesktopSavedFilterGroup(props: { ids: Ids; index: number; group: ReferenceFilterGroup; onDone: () => void }) {
  const query = signal("");
  const active = signal(0);
  const focused = signal(false);
  const composing = signal(false);
  const list = signal<ListRef | null>(null);
  const rows = new Map<number, ViewRef>();
  const activeRow = signal<ViewRef | null>(null);
  const options = computed(() => {
    const { all, shown } = savedFilters(props.group, query());
    return [...all, ...shown];
  });
  const activeIndex = () => Math.min(active(), Math.max(options().length - 1, 0));
  effect(() => { activeRow.set(rows.get(activeIndex()) ?? null); });
  const setActive = (index: number) => {
    active.set(index);
    if (options().length > 0) list()?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
  };
  const move = (delta: number) => setActive(Math.max(0, Math.min(options().length - 1, activeIndex() + delta)));
  const choose = (option: FilterOption | undefined) => {
    if (!option) return;
    props.group.onSelect(option.value);
    props.onDone();
  };
  effect(() => {
    if (!focused() || composing()) return;
    return keymap.bind({
      down: () => move(1),
      up: () => move(-1),
      ...Object.fromEntries(Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([key, direction]) => [key, () => move(direction === "down" ? 1 : -1)])),
      home: () => setActive(0),
      end: () => setActive(Math.max(options().length - 1, 0)),
      escape: props.onDone,
    }, { when: "always", forFocus: true, overFocused: true, repeat: true });
  });
  const id = (part: string) => props.ids(`group-${props.index}-${part}`);
  return () => (
    <View class="min-h-0">
      <View class="h-8 flex-row items-center gap-2 border-b border-border px-3">
        <Icon name="search" class="size-4 shrink-0 opacity-50" />
        <Input
          testID={id("search")}
          role="combobox"
          accessibilityLabel={props.group.label}
          accessibilityState={{ expanded: true }}
          accessibilityControls={list()}
          accessibilityActiveDescendant={options().length > 0 ? activeRow() : null}
          placeholder={props.group.label}
          value={query()}
          onChange={({ value }) => {
            query.set(value);
            setActive(0);
          }}
          submitBehavior="submit"
          onSubmit={() => { if (!composing()) choose(options()[activeIndex()]); }}
          onFocus={() => focused.set(true)}
          onBlur={() => {
            focused.set(false);
            composing.set(false);
          }}
          onCompositionChange={({ composing: next }) => composing.set(next)}
          class="h-8 min-w-0 flex-1 rounded-[9px] bg-transparent py-2 text-[12.5px] leading-[18px] text-foreground placeholder:text-muted-foreground"
        />
      </View>
      <List
        testID={id("list")}
        ref={(ref) => list.set(ref)}
        each={options()}
        keyExtractor={(_option, index) => String(index)}
        estimatedItemSize={desktopSavedFilterRow()}
        role="listbox"
        accessibilityLabel={props.group.label}
        style={{ height: savedFilterListHeight(options().length, desktopSavedFilterRow()) }}
        contentClass="py-1"
      >
        {(option, index) => {
          const rowIndex = index();
          cleanup(() => {
            rows.delete(rowIndex);
            if (rowIndex === activeIndex()) activeRow.set(null);
          });
          return (
            <View
              testID={id(`option-${index()}`)}
              ref={(ref) => {
                rows.set(index(), ref);
                if (index() === activeIndex()) activeRow.set(ref);
              }}
              role="option"
              accessibilityLabel={option().label}
              accessibilityState={{ selected: option().value === props.group.value }}
              onPress={() => choose(option())}
              class={cx(
                "relative w-full flex-row items-center gap-2 rounded-[9px] px-2 py-1.5 text-[12.5px] leading-[18px] hover:bg-interactive-hover",
                index() === activeIndex() && "bg-interactive-hover text-interactive-hover-foreground",
              )}
            >
              <SavedFilterCheck selected={option().value === props.group.value} />
              <Text class="min-w-0 flex-1 truncate">{option().label}</Text>
            </View>
          );
        }}
      </List>
    </View>
  );
}

function MobileSavedFilterGroup(props: { ids: Ids; index: number; group: ReferenceFilterGroup; onDone?: () => void }) {
  const query = signal("");
  const choose = (value: string) => {
    props.group.onSelect(value);
    props.onDone?.();
  };
  const id = (part: string) => props.ids(`group-${props.index}-${part}`);
  const all = computed(() => savedFilters(props.group, "").all);
  const shown = computed(() => savedFilters(props.group, query()).shown);
  const height = (rowHeight: number) => savedFilterListHeight(shown().length, rowHeight);
  return (
      <>
        <MobileSheetSearch testID={id("search")} value={query()} onChange={(next) => query.set(next)} placeholder={props.group.label} />
        {all().map((option, index) => (
          <MobileSheetRow
            testID={id(`option-${index}`)}
            label={option.label}
            selected={option.value === props.group.value}
            onPress={() => choose(option.value)}
          />
        ))}
        <List
          testID={id("list")}
          each={shown()}
          keyExtractor={(option) => option.value}
          estimatedItemSize={mobileSavedFilterRow()}
          role="group"
          accessibilityLabel={props.group.label}
          class={`h-[${height(mobileSavedFilterRow())}px] pointer-coarse:h-[${height(touchSavedFilterRow())}px]`}
          contentClass="py-1"
        >
          {(option, index) => (
            <MobileSheetRow
              testID={id(`option-${all().length + index()}`)}
              label={option().label}
              selected={option().value === props.group.value}
              onPress={() => choose(option().value)}
            />
          )}
        </List>
      </>
  );
}

export function ReferenceFilterPanel(props: ReferenceFilterPanelProps) {
  const open = signal(props.defaultOpen === true);
  const dismiss = () => open.set(false);
  const id: Ids = (part) => (props.testID ? `${props.testID}-${part}` : undefined);
  const max = () => props.maxFilterLabels ?? DEFAULT_MAX_FILTER_LABELS;
  const pressed = () => props.summary !== "";
  const accessibleLabel = () => props.ariaLabel ?? (pressed() ? `${props.title}: ${props.summary}` : props.title);
  const tooltip = () => props.triggerTitle ?? (pressed() ? `${props.title} · ${props.summary}` : props.title);

  const trigger = (onOpen?: () => void): JSX.Element => {
    if (props.appearance === "icon") {
      return (
        <View
          testID={props.testID}
          role="button"
          focusable
          accessibilityLabel={accessibleLabel()}
          accessibilityState={{ pressed: pressed(), expanded: props.mobile ? undefined : open(), hasPopup: true }}
          tooltip={<TooltipContent><Text>{tooltip()}</Text></TooltipContent>}
          onPress={onOpen}
          class={cx(
            "size-6 shrink-0 items-center justify-center rounded-md",
            pressed() ? PRESSED_CLASS : "text-muted-foreground hover:bg-interactive-hover hover:text-foreground",
          )}
        >
          <Icon name="filter-3" class="size-4" />
        </View>
      );
    }
    return (
      <View
        testID={props.testID}
        role="button"
        focusable
        accessibilityLabel={accessibleLabel()}
        accessibilityState={{ expanded: props.mobile ? undefined : open(), hasPopup: true }}
        tooltip={<TooltipContent><Text>{tooltip()}</Text></TooltipContent>}
        onPress={onOpen}
        class={cx(dropdownTriggerVariants({ size: props.mobile ? "mobile" : "default" }), "min-w-0 shrink-0", props.mobile ? "max-w-[45%]" : "max-w-[18rem]")}
      >
        <DropdownTriggerEdges />
        <View class="min-w-0 shrink flex-row items-center gap-1.5">
          <Icon name="filter-3" class="size-4 shrink-0 text-muted-foreground" />
          {props.summary ? <Text testID={id("summary")} class="min-w-0 shrink truncate">{props.summary}</Text> : <View />}
        </View>
        <Icon name="arrow-down-s" class="size-4 shrink-0 text-muted-foreground opacity-50" />
      </View>
    );
  };

  const mobile = computed(() => props.mobile);
  const readProviderLabels = computed(() => props.readProviderLabels);
  const visibleLabels = computed(() => open() || !readProviderLabels() ? props.labelSection : null);
  const providerLabels = computed(() => {
    const section = visibleLabels();
    return section?.kind === "provider" ? [section] : [];
  });
  const localLabels = computed(() => {
    const section = visibleLabels();
    return section?.kind === "labels" ? [section] : [];
  });
  const labels = (forMobile: boolean) => (
    <>
      <Each of={providerLabels()} key={(section) => section.directory ?? ""}>{(section) => (
        readProviderLabels()
          ? <LiveProviderLabels ids={id} section={section()} mobile={forMobile} max={max()} onDismiss={dismiss} />
          : <ProviderLabelSection ids={id} section={section()} mobile={forMobile} choices={props.providerLabelChoices} max={max()} onDismiss={dismiss} />
      )}</Each>
      <Each of={localLabels()} key={(section) => section.kind}>{(section) => (
        <LocalLabelSection ids={id} section={section()} mobile={forMobile} max={max()} onDismiss={dismiss} />
      )}</Each>
    </>
  );

  return () => {
    if (mobile()) {
      return (
        <>
          {trigger(() => open.set(true))}
          <MobileOverlayPanel testID={id("sheet")} open={open()} title={props.title} onClose={dismiss} closeLabel={t("dialog.common.actions.close")}>
            {props.groups.map((entry, groupIndex) => (
              <MobileSheetSection testID={id(`group-${groupIndex}`)} title={entry.label}>
                {entry.searchable ? (
                  <MobileSavedFilterGroup ids={id} index={groupIndex} group={entry} onDone={dismiss} />
                ) : (
                  entry.options.map((option, optionIndex) => (
                    <MobileSheetRow
                      testID={id(`group-${groupIndex}-option-${optionIndex}`)}
                      label={option.label}
                      selected={option.value === entry.value}
                      disabled={entry.taken}
                      onPress={() => entry.onSelect(option.value)}
                    />
                  ))
                )}
              </MobileSheetSection>
            ))}
            {() => labels(true)}
            {props.onClearAll ? (
              <MobileSheetRow
                testID={id("clear-all")}
                icon="close"
                label={t("session.githubPrPicker.filter.clearAll")}
                onPress={props.onClearAll}
              />
            ) : null}
          </MobileOverlayPanel>
        </>
      );
    }
    return (
      <DropdownMenu
        testID={id("menu")}
        open={open()}
        onOpenChange={(next) => open.set(next)}
        trigger={trigger()}
        align="end"
        contentClass={cx(
          props.appearance === "icon" ? `max-h-[${Math.min(windowSize().height * 0.6, 384)}px]` : "max-h-[28rem]",
          props.labelSection ? "w-64" : "w-56",
        )}
      >
        {props.groups.map((entry, groupIndex) => (
          <>
            {groupIndex > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel testID={id(`group-${groupIndex}`)} label={entry.label} />
            {entry.searchable ? (
              <DesktopSavedFilterGroup ids={id} index={groupIndex} group={entry} onDone={dismiss} />
            ) : (
              <DropdownMenuRadioGroup value={entry.value} onValueChange={entry.onSelect}>
                {entry.options.map((option, optionIndex) => (
                  <DropdownMenuRadioItem
                    testID={id(`group-${groupIndex}-option-${optionIndex}`)}
                    value={option.value}
                    label={option.label}
                    disabled={entry.taken}
                    class={entry.taken ? "opacity-50" : undefined}
                  />
                ))}
              </DropdownMenuRadioGroup>
            )}
          </>
        ))}
        {() => labels(false)}
        {props.onClearAll ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem testID={id("clear-all")} onSelect={props.onClearAll} class="text-muted-foreground">
              <Icon name="close" class="size-3.5" />
              <Text class="min-w-0 flex-1 truncate">{t("session.githubPrPicker.filter.clearAll")}</Text>
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenu>
    );
  };
}
