import { cleanup, computed, keymap, signal, Text, View, type ViewRef, windowSize } from "nsh";
import type { CommandRef } from "nsh/base";
import * as React from "react";

import { useRepositoryLabelReader } from "@/components/references/useRepositoryLabelReader";

import { t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { cx } from "./class-names";
import { Command, type CommandListItem } from "./command";
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { Icon } from "./icon";
import { MobileSheetRow, MobileSheetSearch, MobileSheetSection } from "./mobile-sheet-list/mobile-sheet-list";
import {
  CLEAR_LABELS_ID,
  labelItemID,
  shownLabels,
  toggledLabel,
  withApplied,
  type Ids,
  type LabelChoicesProps,
  type ReferenceFilterLabelChoices,
  type ReferenceFilterLabelSection,
} from "./reference-filter-model";
import { ReferenceLabelChips } from "./reference-picker-row";
import { scaled, textLine } from "./root-size";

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
        <View testID={props.ids("labels-error")} role="alert" class="px-3 py-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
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
  const height = (touch: boolean) => scaled(32) + Math.min(props.shown.length * (touch ? scaled(44) : scaled(12) + textLine(props.tall ? 20 : 18)) + (props.applied.length > 0 ? (touch ? scaled(44) : scaled(12) + textLine(18)) : 0), scaled(props.tall ? (touch ? 308 : 224) : 192));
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
        listClass={props.tall ? "max-h-[14rem] pointer-coarse:max-h-[19.25rem]" : "max-h-[12rem]"}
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

export function ProviderLabelSection(props: {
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

export function LocalLabelSection(props: {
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
            action={hasApplied() ? <View class={`max-w-[${windowSize().width * 0.45}px] flex-row justify-end overflow-hidden`}>{chips()}</View> : undefined}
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

export function LiveProviderLabels(props: Parameters<typeof ProviderLabelSection>[0]) {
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
