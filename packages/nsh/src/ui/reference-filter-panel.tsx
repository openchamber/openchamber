import { cleanup, computed, effect, keymap, List, signal, Text, View, windowSize } from "nsh";
import type { JSX, ListRef, ViewRef } from "nsh";
import { Input } from "nsh/base";
import type { CommandRef } from "nsh/base";
import * as React from "react";
import { labelColor } from "@/components/references/referencePickerItems";
import { useRepositoryLabelReader } from "@/components/references/useRepositoryLabelReader";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import type { Label } from "@/lib/source-control/types";

import { t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { cx } from "./class-names";
import { Command } from "./command";
import type { CommandListItem } from "./command";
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
import { ReferenceLabelChips } from "./reference-picker-row";
import { TooltipContent } from "./tooltip";

export type ReferenceFilterGroup = {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onSelect: (value: string) => void;
  taken: boolean;
  searchable?: boolean;
};

export type ReferenceFilterLabelSection =
  | { kind: "provider"; directory: string | null; applied: readonly string[]; onChange: (labels: string[]) => void }
  | { kind: "labels"; choices: readonly Label[]; applied: readonly string[]; onChange: (labels: string[]) => void };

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

export type ReferenceFilterLabelChoices =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "unsupported" }
  | { status: "ready"; items: readonly Label[] };

type ShownLabel = { name: string; color: string | null };
type FilterOption = ReferenceFilterGroup["options"][number];

const CLEAR_LABELS_ID = "clear";
const labelItemID = (name: string) => `choice-${name}`;
const DEFAULT_MAX_FILTER_LABELS = 20;
const DESKTOP_SAVED_FILTER_ROW_HEIGHT = 30;
const MOBILE_SAVED_FILTER_ROW_HEIGHT = 31;
const TOUCH_SAVED_FILTER_ROW_HEIGHT = 44;
const SAVED_FILTER_LIST_MAX = 192;
const PRESSED_CLASS =
  "bg-interactive-selection text-interactive-selection-foreground hover:bg-interactive-selection hover:text-interactive-selection-foreground active:bg-interactive-selection";

const toggledLabel = (applied: readonly string[], name: string): string[] =>
  applied.includes(name) ? applied.filter((entry) => entry !== name) : [...applied, name];

const withApplied = (listed: readonly Label[], applied: readonly string[]): ShownLabel[] => {
  const names = new Set(listed.map((label) => label.name));
  return [
    ...applied.filter((name) => !names.has(name)).map((name) => ({ name, color: null })),
    ...listed.map((label) => ({ name: label.name, color: labelColor(label.color) })),
  ];
};

const shownLabels = (listed: readonly Label[], applied: readonly string[], query: string): ShownLabel[] => {
  const all = withApplied(listed, applied);
  return query ? rankByQuery(all, query, (label) => [label.name]) : all;
};

const savedFilterListHeight = (count: number, rowHeight: number) => Math.min(SAVED_FILTER_LIST_MAX, 8 + count * rowHeight);

type Ids = (part: string) => string | undefined;

type LabelChoicesProps = {
  ids: Ids;
  choices: ReferenceFilterLabelChoices;
  applied: readonly string[];
  shown: ShownLabel[];
  query: string;
  max: number;
  onQueryChange: (query: string) => void;
  onChange: (labels: string[]) => void;
  onDismiss: () => void;
};

function LabelLimitNote(props: { ids: Ids; applied: readonly string[]; max: number }) {
  return () =>
    props.applied.length < props.max ? null : (
      <View testID={props.ids("labels-limit")} accessibilityLiveRegion="polite" class="px-3 py-2">
        <Text class="text-[12.5px] leading-[18px] text-muted-foreground">
          {t("references.picker.filter.labels.limit", { count: props.max })}
        </Text>
      </View>
    );
}

function LabelChoicesState(props: { ids: Ids; choices: ReferenceFilterLabelChoices; empty: boolean }) {
  return () => {
    const choices = props.choices;
    if (choices.status === "loading") {
      return (
        <View
          testID={props.ids("labels-loading")}
          accessibilityLiveRegion="polite"
          class="flex-row justify-center px-3 py-4"
        >
          <Icon name="loader-4" class="size-4 animate-spin text-muted-foreground motion-reduce:animate-none" />
        </View>
      );
    }
    if (choices.status === "error") {
      return (
        <View testID={props.ids("labels-error")} role="alert" class="px-3 py-2 text-[12.5px] leading-[18px] text-muted-foreground">
          <Text>{t("references.picker.filter.labels.failed")}</Text>
          <Text class="mt-1 break-words">{choices.message}</Text>
        </View>
      );
    }
    if (!props.empty) return null;
    return (
      <View testID={props.ids("labels-empty")} accessibilityLiveRegion="polite" class="px-3 py-4">
        <Text class="text-center text-[13.5px] leading-[20px] text-muted-foreground">{t("references.picker.filter.labels.none")}</Text>
      </View>
    );
  };
}

function useCommandControlKeys(rows: () => string[], command: () => CommandRef | undefined, dismiss: () => void) {
  let highlighted: string | null = null;
  let release: (() => void) | undefined;
  const move = (direction: "down" | "up") => {
    const list = rows();
    if (list.length === 0) return;
    const at = list.indexOf(highlighted ?? "");
    const next = at < 0 ? 0 : direction === "down" ? Math.min(list.length - 1, at + 1) : Math.max(0, at - 1);
    command()?.highlight(list[next]);
  };
  const releaseKeys = () => {
    release?.();
    release = undefined;
  };
  cleanup(releaseKeys);
  return {
    onHighlightChange: (id: string | null) => {
      highlighted = id;
    },
    onFocusIn: () => {
      if (release) return;
      const options = { when: "always", forFocus: true, overFocused: true, repeat: true } as const;
      release = keymap.bind({
        ...Object.fromEntries(Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([key, direction]) => [key, () => move(direction)])),
        escape: dismiss,
      }, options);
    },
    onFocusOut: releaseKeys,
  };
}

function DesktopLabelChoices(props: LabelChoicesProps & { tall: boolean }) {
  let command: CommandRef | undefined;
  const items = computed<CommandListItem[]>(() => [
    ...props.shown.map((label) => ({
      id: labelItemID(label.name),
      label: label.name,
      disabled: props.applied.length >= props.max && !props.applied.includes(label.name),
    })),
    ...(props.applied.length > 0 ? [{ id: CLEAR_LABELS_ID, label: t("references.picker.filter.labels.clear") }] : []),
  ]);
  const keys = useCommandControlKeys(
    () => items().filter((item) => !item.disabled).map((item) => item.id),
    () => command,
    () => props.onDismiss(),
  );
  const byID = computed(() => new Map(props.shown.map((label) => [labelItemID(label.name), label])));
  const height = (touch: boolean) => 32 + Math.min(props.shown.length * (touch ? 44 : props.tall ? 32 : 30) + (props.applied.length > 0 ? (touch ? 44 : 30) : 0), props.tall ? (touch ? 308 : 224) : 192);
  return () => (
    <>
    <View class={`min-h-0 shrink-0 flex-col h-[${height(false)}px] pointer-coarse:h-[${height(true)}px]`} onFocusIn={keys.onFocusIn} onFocusOut={keys.onFocusOut}>
      <Command
        testID={props.ids("labels")}
        ref={(ref) => {
          command = ref;
        }}
        items={items()}
        shouldFilter={false}
        placeholder={t("references.picker.filter.labels.search")}
        accessibilityLabel={t("references.picker.filter.labels.search")}
        query={props.query}
        onQueryChange={props.onQueryChange}
        onHighlightChange={keys.onHighlightChange}
        onCancel={props.onDismiss}
        onSelect={(id) => {
          if (id === CLEAR_LABELS_ID) {
            props.onChange([]);
            return;
          }
          const label = byID().get(id);
          if (label && (props.applied.includes(label.name) || props.applied.length < props.max)) {
            props.onChange(toggledLabel(props.applied, label.name));
          }
        }}
        listClass={props.tall ? "max-h-[224px] pointer-coarse:max-h-[308px]" : "max-h-[192px]"}
        renderItem={(item) => {
          if (item.id === CLEAR_LABELS_ID) {
            return (
              <View class="min-w-0 flex-1 flex-row items-center gap-2 text-muted-foreground">
                <View class="size-4 shrink-0 items-center justify-center">
                  <Icon name="close" class="size-3.5" />
                </View>
                <Text class="min-w-0 flex-1 truncate">{item.label}</Text>
              </View>
            );
          }
          const label = byID().get(item.id);
          if (!label) return null;
          return (
            <View class={cx("max-w-full min-w-0 flex-1 flex-row items-center gap-2", props.tall && "h-5 pointer-coarse:h-8")}>
              <View class="size-4 shrink-0 items-center justify-center">
                {props.applied.includes(label.name) ? (
                  <Icon name="check" class="size-4 text-foreground" />
                ) : null}
              </View>
              <View class="min-w-0 flex-1 flex-row items-center gap-2">
                <ReferenceLabelChips labels={[label]} />
              </View>
            </View>
          );
        }}
      />
    </View>
    <LabelChoicesState ids={props.ids} choices={props.choices} empty={props.shown.length === 0} />
    <LabelLimitNote ids={props.ids} applied={props.applied} max={props.max} />
    </>
  );
}

function MobileLabelChoices(props: LabelChoicesProps) {
  return () => (
    <>
      <MobileSheetSearch
        testID={props.ids("labels-search")}
        value={props.query}
        onChange={props.onQueryChange}
        placeholder={t("references.picker.filter.labels.search")}
      />
      <LabelChoicesState ids={props.ids} choices={props.choices} empty={props.shown.length === 0} />
      <LabelLimitNote ids={props.ids} applied={props.applied} max={props.max} />
      {props.shown.map((label) => (
        <MobileSheetRow
          testID={props.ids(`labels-${labelItemID(label.name)}`)}
          accessibilityLabel={label.name}
          label={<ReferenceLabelChips labels={[label]} mobile />}
          selected={props.applied.includes(label.name)}
          disabled={props.applied.length >= props.max && !props.applied.includes(label.name)}
          onPress={() => props.onChange(toggledLabel(props.applied, label.name))}
        />
      ))}
      {props.applied.length > 0 ? (
        <MobileSheetRow
          testID={props.ids("labels-clear")}
          icon="close"
          label={t("references.picker.filter.labels.clear")}
          onPress={() => props.onChange([])}
        />
      ) : null}
    </>
  );
}

function ProviderLabelSection(props: {
  ids: Ids;
  section: Extract<ReferenceFilterLabelSection, { kind: "provider" }>;
  mobile: boolean;
  choices?: ReferenceFilterLabelChoices;
  max: number;
  onDismiss: () => void;
}) {
  const query = signal("");
  const available = computed(() => props.choices !== undefined && props.choices.status !== "unsupported");
  const choices = (): ReferenceFilterLabelChoices => props.choices ?? { status: "unsupported" };
  const shown = computed(() => {
    const current = choices();
    return shownLabels(current.status === "ready" ? current.items : [], props.section.applied, query());
  });
  const body = {
    get ids() { return props.ids; },
    get choices() { return choices(); },
    get applied() { return props.section.applied; },
    get shown() { return shown(); },
    get query() { return query(); },
    get max() { return props.max; },
    onQueryChange: (next: string) => query.set(next),
    onChange: (labels: string[]) => props.section.onChange(labels),
    onDismiss: () => props.onDismiss(),
  };
  return () => {
    if (!available()) return null;
    const label = t("references.picker.filter.group.labels");
    if (props.mobile) {
      return (
        <MobileSheetSection testID={props.ids("labels-section")} title={label}>
          <MobileLabelChoices {...body} />
        </MobileSheetSection>
      );
    }
    return (
      <>
        <DropdownMenuSeparator />
        <DropdownMenuLabel testID={props.ids("labels-heading")} label={label} />
        <DesktopLabelChoices {...body} tall={false} />
      </>
    );
  };
}

function LocalLabelSection(props: {
  ids: Ids;
  section: Extract<ReferenceFilterLabelSection, { kind: "labels" }>;
  mobile: boolean;
  max: number;
  onDismiss: () => void;
}) {
  const query = signal("");
  const expanded = signal(false);
  let section: ViewRef | undefined;
  const sectionRef = (node: ViewRef) => { section = node; };
  const toggle = () => {
    expanded.set(!expanded());
    query.set("");
    if (expanded()) section?.reveal({ vertical: props.mobile ? "start" : "end", animated: false });
  };
  const choices = computed((): ReferenceFilterLabelChoices => ({ status: "ready", items: props.section.choices }));
  const shown = computed(() => shownLabels(props.section.choices, props.section.applied, query()));
  const body = {
    get ids() { return props.ids; },
    get choices() { return choices(); },
    get applied() { return props.section.applied; },
    get shown() { return shown(); },
    get query() { return query(); },
    get max() { return props.max; },
    onQueryChange: (next: string) => query.set(next),
    onChange: (labels: string[]) => props.section.onChange(labels),
    onDismiss: () => props.onDismiss(),
  };
  const hasApplied = computed(() => props.section.applied.length > 0);
  const appliedChips = computed(() => {
    const applied = props.section.applied;
    return withApplied(props.section.choices, applied).filter((entry) => applied.includes(entry.name));
  });
  return () => {
    const label = t("references.picker.filter.group.labels");
    const chips = () => hasApplied() ? <ReferenceLabelChips labels={appliedChips()} max={2} mobile={props.mobile} /> : null;
    if (props.mobile) {
      return (
        <View ref={sectionRef} testID={props.ids("labels-section")} role="group" accessibilityLabel={label} class="pt-2 first:pt-0">
          <MobileSheetRow
            testID={props.ids("labels-toggle")}
            expanded={expanded()}
            icon={expanded() ? "arrow-down-s" : "arrow-right-s"}
            label={label}
            onPress={toggle}
            action={hasApplied() ? <View class="max-w-[45vw] flex-row justify-end overflow-hidden">{chips()}</View> : undefined}
          />
          {() => expanded() ? <MobileLabelChoices {...body} /> : null}
        </View>
      );
    }
    return (
      <View ref={sectionRef} testID={props.ids("labels-section")}>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          testID={props.ids("labels-toggle")}
          expanded={expanded()}
          closeOnSelect={false}
          onSelect={toggle}
          class="w-full font-medium text-muted-foreground hover:bg-transparent hover:text-foreground focus:bg-transparent focus:text-foreground"
        >
          <Icon name={expanded() ? "arrow-down-s" : "arrow-right-s"} class="size-3.5 text-current" />
          <Text class="shrink-0">{label}</Text>
          {() => hasApplied() ? <View class="ms-auto min-w-0 flex-row justify-end overflow-hidden">{chips()}</View> : null}
        </DropdownMenuItem>
        {() => expanded() ? <DesktopLabelChoices {...body} tall /> : null}
      </View>
    );
  };
}

function LiveProviderLabels(props: Parameters<typeof ProviderLabelSection>[0]) {
  const choices = useHook(() => {
    const directory = props.section.directory;
    const { ready, supported, read } = useRepositoryLabelReader(true, directory);
    const [choices, setChoices] = React.useState<ReferenceFilterLabelChoices>({ status: "loading" });
    const readRef = React.useRef(read);
    React.useEffect(() => { readRef.current = read; }, [read]);
    React.useEffect(() => {
      if (!ready || !supported) return;
      let current = true;
      setChoices({ status: "loading" });
      void readRef.current().then(
        (items) => { if (current) setChoices({ status: "ready", items }); },
        (error: unknown) => {
          if (!current) return;
          setChoices(error instanceof Error && "code" in error && error.code === "SOURCE_CONTROL_CAPABILITY_UNSUPPORTED"
            ? { status: "unsupported" }
            : { status: "error", message: error instanceof Error ? error.message : String(error) });
        },
      );
      return () => { current = false; };
    }, [directory, ready, supported]);
    return supported ? choices : undefined;
  });
  return <ProviderLabelSection {...props} choices={choices()} />;
}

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
        estimatedItemSize={DESKTOP_SAVED_FILTER_ROW_HEIGHT}
        role="listbox"
        accessibilityLabel={props.group.label}
        style={{ height: savedFilterListHeight(options().length, DESKTOP_SAVED_FILTER_ROW_HEIGHT) }}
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
          estimatedItemSize={MOBILE_SAVED_FILTER_ROW_HEIGHT}
          role="group"
          accessibilityLabel={props.group.label}
          class={`h-[${height(MOBILE_SAVED_FILTER_ROW_HEIGHT)}px] pointer-coarse:h-[${height(TOUCH_SAVED_FILTER_ROW_HEIGHT)}px]`}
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
        class={cx(dropdownTriggerVariants({ size: props.mobile ? "mobile" : "default" }), "min-w-0 shrink-0", props.mobile ? "max-w-[45%]" : "max-w-[288px]")}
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
          props.appearance === "icon" ? `max-h-[${Math.min(windowSize().height * 0.6, 384)}px]` : "max-h-[448px]",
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
