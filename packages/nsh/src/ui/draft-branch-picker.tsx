import { cleanup, computed, effect, keymap, List, Scroll, signal, Text, untracked, View, windowSize } from "nsh";
import type { InputRef, JSX, ListRef, ViewRef } from "nsh";
import { Input as BaseInput } from "nsh/base";

import type { MachineTargetOption, MachineWorktreeOption } from "@/components/chat/composer/state/machineTargetOptions";
import { matchesRankQuery, rankByQuery } from "@/lib/search/fuzzySearch";

import { t } from "../lib/i18n";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { DROPDOWN_MENU_POPUP_CLASS, MenuPopover } from "./dropdown-menu/dropdown-menu";
import { MainCollisionBoundary } from "./dropdown-menu/main-collision-boundary";
import { dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { WorktreeCreateActions, type CreateMachineWorktree } from "./machine-target-items";
import { createPopupSide } from "./popup-side";
import { TooltipContent, TooltipView } from "./tooltip";
import { takesTooltipPress } from "./tooltip-hold";
import { scaled, textLine } from "./root-size";

const ACTION_CLASS = "w-full flex-row items-center gap-2 rounded-md px-2 py-1.5 text-[13.5px] leading-[20px] hover:bg-interactive-hover focus-visible:bg-interactive-hover";
const META = "text-[12.5px] leading-[18px]";
const rowHeight = () => scaled(12) + textLine(20);
const MAX_LIST_HEIGHT = 600;
const FULLY_SHOWN = { itemVisibleThreshold: 1 };
const POPUP_OFFSET = 4;
const POPUP_PADDING = 5;

export interface DraftBranchOption {
  value: string;
  label: string;
  pending?: boolean;
}

type Section = "root" | "worktrees" | "unknown" | "spaces";

type Row = { value: string; label: string; section: Section; pending?: boolean; note?: string };

type ListItem = { kind: "heading"; key: string; label: string } | { kind: "row"; key: string; row: Row };

export interface DraftRemoteBranches {
  root: string | null;
  target: MachineTargetOption | null;
  machineLabel: string;
  unavailable?: boolean;
  worktrees: readonly MachineWorktreeOption[];
  onCreateWorktree?: CreateMachineWorktree;
}

export interface DraftBranchPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef?: (node: ViewRef | null) => void;
  getComposerInput?: () => { focus: () => void } | null | undefined;
  selectedValue: string;
  selectedDirectory: string | null;
  selectedBranchLabel: string | null;
  selectedBranchIsKnown: boolean;
  selectedIsSpace: boolean;
  selectedIsWorktree: boolean;
  hasUncommittedChanges: boolean;
  labelFolded: boolean;
  labelClass: string;
  shortcut: string;
  projectRootBranchOption: DraftBranchOption | null;
  worktreeBranchOptions: readonly DraftBranchOption[];
  spaceBranchOptions: readonly DraftBranchOption[];
  remote: DraftRemoteBranches | null;
  onSelect: (directory: string) => void;
  onRefresh?: () => void;
  onCreateQuickWorktree: () => void;
  onCreateCustomWorktree?: () => void;
  onCreateSpace?: () => void;
  isIntegrateCheckout?: (directory: string) => boolean;
  testID?: string;
}

export function DraftBranchPicker(props: DraftBranchPickerProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const main = MainCollisionBoundary();
  const place = createPopupSide(() => props.open, main, "bottom");
  const panelHeight = () => place.room() > 0 ? `max-h-[${Math.floor(place.room() - POPUP_OFFSET - POPUP_PADDING)}px]` : "";
  let trigger: ViewRef | null = null;
  let returnFocus = false;

  const change = (next: boolean, reason?: string) => {
    if (next && takesTooltipPress()) return;
    if (next) {
      returnFocus = false;
      props.onRefresh?.();
    } else if (reason === "cancel") {
      returnFocus = true;
    }
    props.onOpenChange(next);
  };
  const close = (focusComposer: boolean) => {
    returnFocus = focusComposer;
    props.onOpenChange(false);
  };

  const label = () => props.selectedBranchLabel ?? t("chat.chatInput.branch");
  return (
    <TooltipView
      class="shrink-0 flex-row"
      tooltip={(
        <TooltipContent showArrow side="top" sideOffset={8} class="max-w-72">
          <View class="gap-1">
            <TooltipLabelWithShortcut label={label()} shortcut={props.shortcut} />
            {props.hasUncommittedChanges ? <Text>{t("chat.draftDirtyNotice.tooltip")}</Text> : null}
          </View>
        </TooltipContent>
      )}
    >
      <MenuPopover
        open={props.open && place.ready()}
        onOpenChange={({ open, reason }) => change(open, reason)}
        onClose={() => {
          if (!returnFocus) return;
          returnFocus = false;
          (props.getComposerInput?.() ?? trigger)?.focus();
        }}
        placement={place.side()}
        align="start"
        offset={POPUP_OFFSET}
        collisionPadding={POPUP_PADDING}
        collisionBoundary={main?.() ?? undefined}
        popupClass={`${DROPDOWN_MENU_POPUP_CLASS} w-72 p-0`}
        trigger={(
          <View
            ref={(node: ViewRef) => {
              trigger = node;
              place.ref(node);
              props.triggerRef?.(node);
            }}
            testID={props.testID}
            role="button"
            focusable
            accessibilityLabel={label()}
            accessibilityState={{ expanded: props.open }}
            class={cx(dropdownTriggerVariants(), "h-7 shrink-0 overflow-hidden bg-transparent from-transparent px-1.5 shadow-none hover:bg-transparent aria-expanded:bg-transparent")}
          >
            {props.selectedIsSpace || props.labelFolded ? (
              <View
                role={props.selectedIsSpace ? "image" : undefined}
                accessibilityLabel={props.selectedIsSpace ? t("sessions.sidebar.group.space") : undefined}
                class="flex-row"
              >
                <Icon
                  name={props.selectedIsSpace ? "instance" : props.selectedIsWorktree ? "worktree" : "git-branch"}
                  class="size-3.5 shrink-0 text-muted-foreground"
                />
              </View>
            ) : null}
            {props.labelFolded ? null : <Text class={cx("min-w-0 flex-1 truncate", props.labelClass)}>{label()}</Text>}
            {props.hasUncommittedChanges ? (
              <View
                testID={part("dirty")}
                role="image"
                accessibilityLabel={t("chat.draftDirtyNotice.label")}
                class="size-1.5 shrink-0 rounded-full bg-status-warning"
              />
            ) : null}
            <Icon name="arrow-down-s" class="size-4 shrink-0 text-muted-foreground opacity-50" />
          </View>
        )}
      >
        {props.open ? <BranchPickerPanel
          testID={part("panel")}
          searchAtBottom={place.side() === "top"}
          heightClass={panelHeight()}
          selectedValue={props.selectedValue}
          selectedDirectory={props.selectedDirectory}
          selectedBranchLabel={props.selectedBranchLabel}
          selectedBranchIsKnown={props.selectedBranchIsKnown}
          projectRootBranchOption={props.projectRootBranchOption}
          worktreeBranchOptions={props.worktreeBranchOptions}
          spaceBranchOptions={props.spaceBranchOptions}
          remote={props.remote}
          isIntegrateCheckout={props.isIntegrateCheckout}
          onPick={(value) => {
            props.onSelect(value);
            close(true);
          }}
          onAction={(action) => {
            close(false);
            action();
          }}
          onCreateQuickWorktree={props.onCreateQuickWorktree}
          onCreateCustomWorktree={props.onCreateCustomWorktree}
          onCreateSpace={props.onCreateSpace}
        /> : null}
      </MenuPopover>
    </TooltipView>
  );
}

type BranchPickerPanelProps = {
  testID?: string;
  searchAtBottom: boolean;
  heightClass: string;
  selectedValue: string;
  selectedDirectory: string | null;
  selectedBranchLabel: string | null;
  selectedBranchIsKnown: boolean;
  projectRootBranchOption: DraftBranchOption | null;
  worktreeBranchOptions: readonly DraftBranchOption[];
  spaceBranchOptions: readonly DraftBranchOption[];
  remote: DraftRemoteBranches | null;
  isIntegrateCheckout?: (directory: string) => boolean;
  onPick: (value: string) => void;
  onAction: (action: () => void) => void;
  onCreateQuickWorktree: () => void;
  onCreateCustomWorktree?: () => void;
  onCreateSpace?: () => void;
};

const headingOf = (section: Section) => {
  if (section === "root") return t("chat.chatInput.projectRoot");
  if (section === "worktrees") return t("chat.chatInput.worktrees");
  if (section === "spaces") return t("spaces.picker.section");
  return null;
};

function BranchPickerPanel(props: BranchPickerPanelProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const query = signal("");
  const activeValue = signal<string | null>(props.selectedValue);
  const searchFocused = signal(false);
  const composing = signal(false);
  let searchField: InputRef | undefined;
  const focusing = requestAnimationFrame(() => searchField?.focus());
  cleanup(() => cancelAnimationFrame(focusing));
  let virtualList: ListRef | undefined;
  let fullyShown: readonly { index: number; key: string }[] = [];

  const rows = computed((): Row[] => {
    const q = query();
    const matches = (label: string) => matchesRankQuery([label], q);
    const ranked = (options: readonly DraftBranchOption[], section: Section): Row[] =>
      rankByQuery(options, q, (option) => [option.label]).map((option) => ({ ...option, section }));
    const remote = props.remote;
    if (remote) {
      const rootLabel = remote.target?.label ?? remote.machineLabel;
      const root: Row[] = remote.root && matches(rootLabel) ? [{
        value: remote.root,
        label: rootLabel,
        section: "root",
        note: remote.target?.startsInWorktree ? t("chat.chatInput.machines.startsInWorktree", { machine: remote.machineLabel }) : undefined,
      }] : [];
      return [...root, ...ranked(remote.worktrees, "worktrees")];
    }
    const unknownLabel = props.selectedBranchLabel ?? "";
    const directory = props.selectedDirectory;
    const showUnknown = directory !== null && !props.selectedBranchIsKnown && !props.isIntegrateCheckout?.(directory) && matches(unknownLabel);
    const root = props.projectRootBranchOption;
    return [
      ...(root && matches(root.label) ? [{ ...root, section: "root" as const }] : []),
      ...ranked(props.worktreeBranchOptions, "worktrees"),
      ...(showUnknown && directory ? [{ value: directory, label: unknownLabel, section: "unknown" as const }] : []),
      ...ranked(props.spaceBranchOptions, "spaces"),
    ];
  });

  const items = computed((): ListItem[] => {
    const result: ListItem[] = [];
    let section: Section | null = null;
    for (const row of rows()) {
      if (row.section !== section) {
        section = row.section;
        const heading = headingOf(section);
        if (heading) result.push({ kind: "heading", key: `heading:${section}`, label: heading });
      }
      result.push({ kind: "row", key: `row:${row.value}`, row });
    }
    return result;
  });

  const activeRow = () => {
    const current = activeValue();
    const list = rows();
    return (current !== null && list.some((row) => row.value === current) ? current : list[0]?.value) ?? null;
  };
  const indexOf = (value: string | null) => items().findIndex((item) => item.kind === "row" && item.row.value === value);
  const listHeight = () => Math.min(MAX_LIST_HEIGHT, windowSize().height - scaled(160));
  const virtual = computed(() => items().length * rowHeight() > MAX_LIST_HEIGHT);
  const reveal = (index: number) => {
    const list = items();
    const shown = fullyShown.filter((row) => list[row.index]?.key === row.key);
    if (shown.some((row) => row.index === index)) return;
    const last = shown.at(-1)?.index ?? -1;
    virtualList?.scrollToIndex({ index, animated: false, viewPosition: last >= 0 && last < index ? 1 : 0 });
  };

  const move = (delta: 1 | -1) => {
    const list = rows();
    if (list.length === 0) return;
    const index = list.findIndex((row) => row.value === activeRow());
    const next = list[Math.max(0, Math.min(list.length - 1, index + delta))];
    if (!next) return;
    activeValue.set(next.value);
    const rowIndex = indexOf(next.value);
    if (virtual() && rowIndex >= 0) reveal(rowIndex);
  };

  effect(() => {
    if (!searchFocused() || composing()) return;
    const options = { when: "always", forFocus: true, overFocused: true } as const;
    const releaseMoves = keymap.bind({
      down: () => move(1),
      up: () => move(-1),
      "ctrl+n": () => move(1),
      "ctrl+p": () => move(-1),
    }, { ...options, repeat: true });
    const releaseEnter = keymap.bind("enter", () => {
      const value = activeRow();
      if (value !== null) props.onPick(value);
    }, options);
    return () => {
      releaseMoves();
      releaseEnter();
    };
  });

  const runAction = (action: () => void) => () => props.onAction(action);
  const renderItem = (item: ListItem, index: number) => item.kind === "heading" ? (
    <View testID={part(`heading-${index}`)} class="px-2 py-1.5">
      <Text class={cx(META, "font-medium text-muted-foreground")}>{item.label}</Text>
    </View>
  ) : (
    <BranchRow
      testID={part(`row-${index}`)}
      row={item.row}
      remote={props.remote !== null}
      active={item.row.value === activeRow()}
      current={item.row.value === props.selectedValue}
      onHover={() => activeValue.set(item.row.value)}
      onPick={() => props.onPick(item.row.value)}
    />
  );

  const search = () => (
    <View class={cx("h-8 flex-row items-center gap-2 px-3", props.searchAtBottom ? "border-t border-border" : "border-b border-border")}>
      <Icon name="search" class="size-4 shrink-0 opacity-50" />
      <BaseInput
        testID={part("search")}
        role="combobox"
        autoFocus
        ref={(node: InputRef) => { searchField = node; }}
        onFocus={() => searchFocused.set(true)}
        onBlur={() => { searchFocused.set(false); composing.set(false); }}
        onCompositionChange={({ composing: next }) => composing.set(next)}
        accessibilityLabel={t("chat.chatInput.draftPicker.searchBranches")}
        placeholder={t("chat.chatInput.draftPicker.searchBranches")}
        value={query()}
        onChange={({ value }) => {
          query.set(value);
          activeValue.set(null);
          if (virtual()) virtualList?.scrollToIndex({ index: 0, animated: false });
        }}
        submitBehavior="submit"
        class={cx("h-8 min-w-0 flex-1 bg-transparent py-2 placeholder:text-muted-foreground", META)}
      />
    </View>
  );
  const actions = () => {
    const remote = props.remote;
    const remoteRoot = remote?.root ?? null;
    const createOnMachine = remote && remoteRoot && remote.onCreateWorktree && !remote.unavailable ? remote.onCreateWorktree : null;
    return !remote || createOnMachine ? (
      <View class="px-1 pt-1">
        {remote && createOnMachine && remoteRoot ? (
          <WorktreeCreateActions
            className={ACTION_CLASS}
            machine={remote.machineLabel}
            onQuick={runAction(() => createOnMachine(remoteRoot, "quick"))}
            onCustom={runAction(() => createOnMachine(remoteRoot, "custom"))}
          />
        ) : (
          <WorktreeCreateActions
            className={ACTION_CLASS}
            onQuick={runAction(props.onCreateQuickWorktree)}
            onCustom={props.onCreateCustomWorktree ? runAction(props.onCreateCustomWorktree) : undefined}
          />
        )}
      </View>
    ) : null;
  };
  const listView = () => virtual() ? (
    <List
      ref={(node) => { virtualList = node; }}
      each={items()}
      testID={part("list")}
      role="listbox"
      accessibilityLabel={t("chat.chatInput.branch")}
      estimatedItemSize={rowHeight()}
      initialScrollIndex={untracked(() => Math.max(0, indexOf(activeRow())))}
      viewabilityConfig={FULLY_SHOWN}
      onViewableItemsChange={({ viewableItems }) => { fullyShown = viewableItems; }}
      keyExtractor={(item) => item.key}
      class={`h-[${listHeight()}px] min-h-0 shrink`}
      contentClass="p-1"
    >
      {(item, index) => <ListCell draw={() => renderItem(item(), index())} />}
    </List>
  ) : (
    <Scroll testID={part("list")} role="listbox" accessibilityLabel={t("chat.chatInput.branch")} class={`max-h-[${listHeight()}px] min-h-0 shrink p-1`}>
      {items().length === 0 ? (
        <View testID={part("empty")} accessibilityLiveRegion="polite" class="px-3 py-6">
          <Text class="text-center text-[13.5px] leading-[20px] text-muted-foreground">{t("chat.chatInput.draftPicker.noBranchesFound")}</Text>
        </View>
      ) : items().map(renderItem)}
    </Scroll>
  );
  const space = () => {
    const onCreateSpace = props.onCreateSpace;
    return !props.remote && onCreateSpace ? (
      <View class="px-1 pb-1">
        <View testID={part("new-space")} role="button" focusable onPress={runAction(onCreateSpace)} class={ACTION_CLASS}>
          <Icon name="add" class="size-4 shrink-0 text-muted-foreground" />
          <Text>{t("spaces.picker.new")}</Text>
        </View>
      </View>
    ) : null;
  };
  const searchAtBottom = computed(() => props.searchAtBottom);
  return (
    <View
      testID={props.testID}
      role="dialog"
      accessibilityLabel={t("chat.chatInput.branch")}
      class={cx("min-h-0 w-full flex-col overflow-hidden rounded-xl text-surface-elevated-foreground", props.heightClass)}
    >
      {searchAtBottom() ? space() : search()}
      {searchAtBottom() ? null : actions()}
      {listView()}
      {searchAtBottom() ? actions() : space()}
      {searchAtBottom() ? search() : null}
    </View>
  );
}

function ListCell(props: { draw: () => JSX.Element }) {
  return () => props.draw();
}

function BranchRow(props: {
  testID?: string;
  row: Row;
  remote: boolean;
  active: boolean;
  current: boolean;
  onHover: () => void;
  onPick: () => void;
}) {
  return () => {
    const { row } = props;
    const icon = row.section === "spaces" ? "instance" : props.remote && row.section === "worktrees" ? "worktree" : null;
    return (
      <View
        testID={props.testID}
        role="option"
        accessibilityState={{ selected: props.active }}
        onMouseEnter={props.active ? undefined : props.onHover}
        onPress={props.onPick}
        class={cx(
          "relative max-w-full flex-row items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-interactive-hover",
          META,
          props.active && "bg-interactive-selection text-interactive-selection-foreground",
        )}
      >
        {icon ? <Icon name={icon} class="size-3.5 shrink-0 text-muted-foreground" /> : null}
        <View class="min-w-0 flex-1 flex-col">
          <Text class="truncate" style={{ writingDirection: "auto" }}>{`${row.pending ? "⏳ " : ""}${row.label}`}</Text>
          {row.note ? <Text class="truncate text-[12px] leading-[17px] text-muted-foreground">{row.note}</Text> : null}
        </View>
        {props.current ? <Icon name="check" class="size-4 shrink-0 text-muted-foreground" /> : null}
      </View>
    );
  };
}
