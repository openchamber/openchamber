import { cleanup, computed, inputModality, keymap, platform, signal, Text, View } from "nsh";
import type { CommandRef } from "nsh/base";

import type { PinnableItem, PinnableSection, ResolvedStarter } from "@/components/chat/useDraftStarters";

import { t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { Command } from "./command";
import type { CommandListItem } from "./command";
import { filterAndSort } from "./command-score";
import { Icon } from "./icon";
import { icons } from "./icons";
import type { IconName } from "./icons";
import { InputEscapeAction } from "./input/input";
import { TooltipContent } from "./tooltip";
import { scaled, textLine } from "./root-size";

const PICKER_SECTIONS = [
  { key: "built-in", headingKey: "chat.draftStarters.sectionBuiltIn" },
  { key: "command", headingKey: "chat.draftStarters.sectionCommands" },
  { key: "skill", headingKey: "chat.draftStarters.sectionSkills" },
] as const satisfies readonly { key: PinnableSection; headingKey: I18nKey }[];

export type OverflowActions = {
  onRun: (starter: ResolvedStarter) => void;
  onRemove: (starter: ResolvedStarter) => void;
  onToggleShared: (starter: ResolvedStarter) => void;
  moveToFrontTarget: (starter: ResolvedStarter) => string | null;
  onMoveToFront: (starter: ResolvedStarter, targetId: string) => void;
};

export type StarterPickerListProps = {
  pinnable: PinnableItem[];
  onPick: (item: PinnableItem) => void;
  overflow: ResolvedStarter[];
  actions: OverflowActions;
  className?: string;
  /** The most the command may take. Unset, the list fills the height it is given. */
  maxHeight?: number;
  mobile?: boolean;
  testID?: string;
};

// React's command list scrolls inside a dialog that shrinks to its rows; NSH's list fills its
// parent, so a dialog sized by its content gave it almost none and clipped the rows. The
// bounds below are the classes Command draws with: a 32pt search bar, a 40pt group block
// (`mt-1` plus the heading's 24pt line and `py-1.5`), 30pt rows, 36pt rows that hold a 24pt
// action, the 4pt gap between groups (a 4pt separator margin, no drawn line, plus the next
// group's `mt-1`, matching React's `p-1` on both group edges) and the list's 4pt bottom padding.
const SEARCH_HEIGHT = 32;
const MOBILE_SEARCH_HEIGHT = 36;
const EMPTY_HEIGHT = 68;
const GROUP_HEIGHT = 40;
const GROUP_SEPARATOR_HEIGHT = 4;
const ACTION_ROW_HEIGHT = 36;
const LIST_PADDING_BOTTOM = 4;

type OverflowActionProps = {
  label: string;
  icon: IconName;
  onAction: () => void;
  testID?: string;
};

const touch = platform.idiom === "phone" || platform.idiom === "pad";

function OverflowAction(props: OverflowActionProps) {
  const opened = signal<"keyboard" | "touch" | undefined>(undefined);
  let closeTimer: ReturnType<typeof setTimeout> | undefined;
  let unbind: (() => void)[] = [];
  const release = () => { unbind.splice(0).forEach(remove => remove()); };
  cleanup(release);
  cleanup(() => clearTimeout(closeTimer));

  const activate = () => {
    opened.set(undefined);
    props.onAction();
  };
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      onPress={activate}
      onFocus={() => {
        if (inputModality() === "keyboard") opened.set("keyboard");
        release();
        const options = { when: "always", forFocus: true, overFocused: true } as const;
        unbind = [keymap.bind("enter", activate, options), keymap.bind("space", activate, options)];
      }}
      onBlur={() => {
        release();
        if (opened() === "keyboard") opened.set(undefined);
      }}
      delayLongPress={touch ? 600 : undefined}
      onLongPress={touch ? () => {
        clearTimeout(closeTimer);
        opened.set("touch");
        closeTimer = setTimeout(() => opened.set(undefined), 1600);
      } : undefined}
      tooltip={
        <TooltipContent
          testID={props.testID && `${props.testID}-tooltip`}
          side="top"
          sideOffset={6}
          open={opened() ? true : undefined}
          onOpenChange={open => {
            if (!open && opened() === "keyboard") opened.set(undefined);
          }}
        >
          <Text>{props.label}</Text>
        </TooltipContent>
      }
      class="size-6 shrink-0 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-interactive-hover hover:text-foreground"
    >
      <Icon name={props.icon} class="size-3.5" />
    </View>
  );
}

function nativeIcon(name: ResolvedStarter["icon"]): name is IconName {
  return Object.prototype.hasOwnProperty.call(icons, name);
}

function OverflowRow(props: { starter: ResolvedStarter; actions: OverflowActions; testID?: string }) {
  const target = () => props.actions.moveToFrontTarget(props.starter);
  const actionID = (action: string) => props.testID && `${props.testID}-${action}`;
  const leading = () => {
    const name = props.starter.icon;
    return nativeIcon(name) ? <Icon name={name} class="size-3.5 text-muted-foreground" /> : <View class="size-3.5 shrink-0" />;
  };
  return (
    <>
      {leading()}
      <Text class="min-w-0 flex-1 truncate text-start">{props.starter.label}</Text>
      {target() ? (
        <OverflowAction
          testID={actionID("front")}
          label={t("chat.draftStarters.moveToFront")}
          icon="arrow-up-double"
          onAction={() => {
            const targetId = target();
            if (targetId) props.actions.onMoveToFront(props.starter, targetId);
          }}
        />
      ) : null}
      {props.starter.group === "project" ? (
        <OverflowAction
          testID={actionID("share")}
          label={t(props.starter.shared ? "chat.draftStarters.makePersonal" : "chat.draftStarters.share")}
          icon={props.starter.shared ? "user" : "team"}
          onAction={() => props.actions.onToggleShared(props.starter)}
        />
      ) : null}
      {!props.starter.shared ? (
        <OverflowAction
          testID={actionID("remove")}
          label={t("chat.draftStarters.remove")}
          icon="close"
          onAction={() => props.actions.onRemove(props.starter)}
        />
      ) : null}
    </>
  );
}

type PickerRow = CommandListItem & {
  searchValue: string;
  source: { starter: ResolvedStarter } | { item: PinnableItem };
};

export function StarterPickerList(props: StarterPickerListProps) {
  const query = signal("");
  const rows = computed<PickerRow[]>(() => [
    ...props.overflow.map(starter => ({
      id: `pinned-${starter.id}`,
      label: starter.label,
      searchValue: `pinned ${starter.label} ${starter.id}`.trim(),
      group: t("chat.draftStarters.sectionPinned"),
      source: { starter },
    })),
    ...PICKER_SECTIONS.flatMap(section => props.pinnable
      .filter(item => item.section === section.key)
      .map(item => ({
        id: `pick-${item.type}:${item.name}`,
        label: item.label,
        searchValue: `${item.section} ${item.label} ${item.name}`.trim(),
        group: t(section.headingKey),
        source: { item },
      }))),
  ]);
  const shown = computed(() => filterAndSort(rows().map(row => ({
    label: row.searchValue,
    group: row.group,
    row,
  })), query()).map(entry => entry.row));
  // What the rows need, so a short list keeps React's small dialog and a long one stops at
  // the cap instead of asking the dialog for more than the window holds.
  const naturalHeight = () => {
    const visible = shown();
    const searchHeight = scaled(props.mobile ? MOBILE_SEARCH_HEIGHT : SEARCH_HEIGHT);
    if (visible.length === 0) return searchHeight + scaled(EMPTY_HEIGHT);
    let height = searchHeight + scaled(LIST_PADDING_BOTTOM);
    let previousGroup: string | undefined;
    for (const row of visible) {
      if (row.group !== previousGroup) {
        height += scaled(GROUP_HEIGHT + (previousGroup === undefined ? 0 : GROUP_SEPARATOR_HEIGHT));
        previousGroup = row.group;
      }
      height += "starter" in row.source ? scaled(ACTION_ROW_HEIGHT) : scaled(12) + textLine(props.mobile ? 23 : 18);
    }
    return height;
  };
  const boundedStyle = computed(() =>
    props.maxHeight === undefined ? undefined : { height: Math.min(props.maxHeight, naturalHeight()) },
  );
  const rowByID = computed(() => new Map(rows().map(row => [row.id, row])));
  let command: CommandRef | undefined;
  let highlighted: string | null = null;
  const escapeAction = InputEscapeAction();
  const bindings: (() => void)[] = [];
  const release = () => { bindings.splice(0).forEach(remove => remove()); };
  cleanup(release);

  const step = (direction: 1 | -1, byGroup = false) => {
    const items = shown();
    const current = items.findIndex(row => row.id === highlighted);
    const group = items[current]?.group;
    const adjacent = direction === 1 ? items.slice(current + 1) : items.slice(0, Math.max(current, 0)).reverse();
    const nextGroup = byGroup ? adjacent.find(row => row.group !== group)?.group : undefined;
    const target = nextGroup === undefined ? adjacent[0] : items.find(row => row.group === nextGroup);
    if (target) command?.highlight(target.id);
  };
  const bind = () => {
    if (bindings.length) return;
    const options = { when: "always", forFocus: true, overFocused: true, repeat: true } as const;
    if (escapeAction) {
      bindings.push(keymap.bind("escape", escapeAction, { ...options, repeat: false }));
    }
    bindings.push(
      keymap.bind("ctrl+j", () => step(1), options),
      keymap.bind("ctrl+k", () => step(-1), options),
      keymap.bind("alt+down", () => step(1, true), options),
      keymap.bind("alt+up", () => step(-1, true), options),
      keymap.bind("cmd+down", () => {
        const last = shown().at(-1);
        if (last) command?.highlight(last.id);
      }, options),
      keymap.bind("cmd+up", () => {
        const first = shown()[0];
        if (first) command?.highlight(first.id);
      }, options),
    );
  };

  const select = (id: string) => {
    const source = rowByID().get(id)?.source;
    if (!source) return;
    if ("starter" in source) props.actions.onRun(source.starter);
    else props.onPick(source.item);
  };

  return (
    <View
      class={props.maxHeight === undefined ? "h-full w-full min-h-0" : "w-full min-h-0 flex-col"}
      style={boundedStyle()}
      onFocusIn={bind}
      onFocusOut={release}
    >
      <Command
        ref={node => { command = node; }}
        testID={props.testID}
        class={props.className}
        items={shown()}
        query={query()}
        shouldFilter={false}
        // React's CommandGroup pads each group 4pt on both edges and draws no line between
        // them; the default separator's `h-px bg-border` drew a divider React's picker lacks.
        separatorClass="mt-1"
        placeholder={t("chat.draftStarters.searchPlaceholder")}
        accessibilityLabel={t("chat.draftStarters.searchPlaceholder")}
        empty={t("chat.draftStarters.empty")}
        onQueryChange={query.set}
        onHighlightChange={id => { highlighted = id; }}
        onSelect={select}
        itemClass={props.mobile ? () => "text-[16px] leading-[23px]" : undefined}
        searchBarClass={props.mobile ? "h-9" : undefined}
        searchClass={props.mobile ? "h-9 text-[16px] leading-[23px]" : undefined}
        renderItem={row => {
          const entry = () => rowByID().get(row.id);
          const starter = () => {
            const source = entry()?.source;
            return source && "starter" in source ? source.starter : undefined;
          };
          const initial = starter();
          return initial ? (
            <OverflowRow
              starter={starter() ?? initial}
              actions={props.actions}
              testID={props.testID && `${props.testID}-${row.id}`}
            />
          ) : <Text class="min-w-0 shrink truncate text-start">{entry()?.label ?? row.label}</Text>;
        }}
      />
    </View>
  );
}
