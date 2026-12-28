import { batch, cleanup, computed, keymap, signal, Text, View, windowSize } from "nsh";
import { Button } from "nsh/base";
import type { CommandRef } from "nsh/base";
import type { ScheduledTaskTargetRow } from "@/components/session/scheduledTaskTargetResults";
import type { Session } from "@/lib/opencode/model";

import { t } from "../lib/i18n";
import { cx } from "./class-names";
import { Command } from "./command";
import type { CommandListItem } from "./command";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { DropdownTriggerEdges, dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSearch } from "./mobile-sheet-list/mobile-sheet-list";
import { scaled, textLine } from "./root-size";

export type ScheduledTaskTargetResults = {
  selected: ScheduledTaskTargetRow | null;
  rows: ScheduledTaskTargetRow[];
  more: boolean;
};

export type ScheduledTaskTargetPickerProps = {
  value: string;
  eligible: readonly Session[];
  known: readonly Session[];
  load: "loading" | "error" | "ready";
  isMobile: boolean;
  onSelect: (sessionId: string) => void;
  targetResults?: (query: string) => ScheduledTaskTargetResults;
  testID?: string;
};

const NO_RESULTS: ScheduledTaskTargetResults = { selected: null, rows: [], more: false };
const TRIGGER_CLASS = dropdownTriggerVariants({ size: "default" });
const MOBILE_TRIGGER_CLASS = TRIGGER_CLASS.replace(" aria-expanded:bg-dropdown-trigger-bg-open aria-expanded:from-transparent", "");
const SEARCH_HEIGHT = 32;
const EMPTY_HEIGHT = 68;
const MORE_HEIGHT = 34;
const MAX_POPUP_HEIGHT = 384;

export function ScheduledTaskTargetPicker(props: ScheduledTaskTargetPickerProps) {
  const open = signal(false);
  const query = signal("");
  const closingResults = signal<ScheduledTaskTargetResults>(NO_RESULTS);
  const triggerWidth = signal(0);
  let command: CommandRef | undefined;
  let highlighted: string | null = null;
  let releaseSearchKeys: (() => void) | undefined;

  const results = computed(() => open() ? props.targetResults?.(query()) ?? NO_RESULTS : closingResults());
  const rows = computed(() => {
    const current = results();
    return current.selected ? [current.selected, ...current.rows] : current.rows;
  });
  const status = computed(() =>
    props.load === "loading"
      ? t("common.loading")
      : props.load === "error"
        ? t("sessions.scheduledTasks.editor.targetLoadFailed")
        : rows().length > 0
          ? null
          : query().trim()
            ? t("sessions.scheduledTasks.editor.target.noMatch")
            : results().more
              ? null
              : t("sessions.scheduledTasks.editor.target.empty"));
  const moreHint = (): string | null =>
    props.load === "ready" && results().more ? t("sessions.scheduledTasks.editor.target.keepTyping") : null;
  const triggerLabel = () =>
    (props.value && (props.known.find((session) => session.id === props.value)?.title.trim() || props.value))
    || t("sessions.scheduledTasks.editor.targetSession");

  const unbindSearchKeys = () => {
    releaseSearchKeys?.();
    releaseSearchKeys = undefined;
  };
  cleanup(unbindSearchKeys);
  const changeOpen = (next: boolean) => {
    if (next === open()) return;
    if (!next) unbindSearchKeys();
    batch(() => {
      if (next) {
        highlighted = null;
        query.set("");
      } else {
        closingResults.set(results());
      }
      open.set(next);
    });
  };
  const choose = (sessionId: string) => {
    if (!open()) return;
    const snapshot = results();
    batch(() => {
      props.onSelect(sessionId);
      unbindSearchKeys();
      closingResults.set(snapshot);
      open.set(false);
    });
  };
  const subagentLabel = (row: ScheduledTaskTargetRow) =>
    row.parentTitle
      ? t("sessions.scheduledTasks.editor.target.subagentOf", { parent: row.parentTitle })
      : t("sessions.scheduledTasks.editor.target.subagent");
  const rowById = computed(() => new Map(rows().map((row) => [row.id, row])));
  const items = computed((): CommandListItem[] => status() ? [] : rows().map((row) => ({
    id: row.id,
    label: row.subagent ? `${row.title} ${subagentLabel(row)}` : row.title,
  })));
  const commandHeight = () => {
    const listHeight = status()
      ? scaled(EMPTY_HEIGHT)
      : rows().reduce((height, row) => height + scaled(12) + textLine(18) * (row.subagent ? 2 : 1), 0);
    return Math.min(scaled(SEARCH_HEIGHT) + listHeight, scaled(MAX_POPUP_HEIGHT - (moreHint() ? MORE_HEIGHT : 0)));
  };
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  const move = (direction: "down" | "up") => {
    const list = items();
    const at = Math.max(0, list.findIndex((row) => row.id === highlighted));
    const next = Math.max(0, Math.min(list.length - 1, at + (direction === "down" ? 1 : -1)));
    if (list[next]) command?.highlight(list[next].id);
  };
  const bindSearchKeys = () => {
    if (!open() || releaseSearchKeys) return;
    const bindings = Object.fromEntries(
      Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([keystroke, direction]) => [keystroke, () => move(direction)]),
    );
    releaseSearchKeys = keymap.bind({ ...bindings, escape: () => changeOpen(false) }, {
      when: "always",
      forFocus: true,
      overFocused: true,
      repeat: true,
    });
  };

  const trigger = () => (
    <Button
      testID={props.testID}
      expanded={open()}
      hasPopup
      accessibilityLabel={triggerLabel()}
      onPress={props.isMobile ? () => changeOpen(true) : undefined}
      onLayout={(event) => triggerWidth.set(event.bounds.size.width)}
      class={cx(props.isMobile ? MOBILE_TRIGGER_CLASS : TRIGGER_CLASS, "w-fit max-w-full self-start")}
    >
      <DropdownTriggerEdges />
      <Text
        testID={id("label")}
        class={cx("min-w-0 shrink truncate", props.value ? "text-foreground" : "text-muted-foreground")}
      >
        {triggerLabel()}
      </Text>
      <Icon name="arrow-down-s" class="text-muted-foreground" />
    </Button>
  );
  const searchPlaceholder = () => t("sessions.scheduledTasks.editor.target.search");

  return () => {
    if (props.isMobile) {
      return (
        <View class="max-w-full items-start">
          {trigger()}
          <MobileOverlayPanel
            testID={id("dialog")}
            open={open()}
            title={t("sessions.scheduledTasks.editor.targetSession")}
            closeLabel={t("dialog.common.actions.close")}
            onClose={() => changeOpen(false)}
            subheader={
              <MobileSheetSearch
                testID={id("search")}
                value={query()}
                onChange={(next) => query.set(next)}
                placeholder={searchPlaceholder()}
              />
            }
          >
            {status() ? (
              <Text testID={id("status")} class="px-2 py-8 text-center text-[12.5px] leading-[18px] text-muted-foreground">
                {status()}
              </Text>
            ) : (
              rows().map((row) => (
                <MobileSheetRow
                  testID={id(`row-${row.id}`)}
                  label={row.title}
                  meta={row.subagent ? subagentLabel(row) : undefined}
                  selected={row.id === props.value}
                  onPress={() => choose(row.id)}
                />
              ))
            )}
            {moreHint() ? (
              <Text testID={id("more")} class="px-2 py-3 text-center text-[12.5px] leading-[18px] text-muted-foreground">
                {moreHint()}
              </Text>
            ) : null}
          </MobileOverlayPanel>
        </View>
      );
    }
    return (
      <DropdownMenu
        testID={id("menu")}
        portalToBody
        open={open()}
        onOpenChange={(next) => changeOpen(next)}
        trigger={trigger()}
        align="start"
        sideOffset={6}
        contentClass="max-h-[24rem] min-w-0 flex-col overflow-hidden p-0"
      >
        <View class="min-h-0 flex-col" style={{ width: Math.min(Math.max(352, triggerWidth()), Math.max(0, windowSize().width - 32)) }}>
          <View
            class="min-h-0 shrink overflow-hidden"
            style={{ height: commandHeight() }}
            onFocusIn={bindSearchKeys}
            onFocusOut={unbindSearchKeys}
          >
            <Command
              testID={id("command")}
              ref={(ref) => {
                command = ref;
              }}
              items={items()}
              shouldFilter={false}
              autoFocus
              placeholder={searchPlaceholder()}
              accessibilityLabel={searchPlaceholder()}
              empty={status() ?? ""}
              listClass="pl-0 pr-[6px] pb-0"
              query={query()}
              onQueryChange={query.set}
              onHighlightChange={(next) => {
                highlighted = next;
              }}
              onSelect={choose}
              onCancel={() => changeOpen(false)}
              renderItem={(item) => {
                const row = rowById().get(item.id);
                if (!row) return null;
                return (
                  <>
                    <View class="min-w-0 shrink flex-col">
                      <Text testID={id(`row-${row.id}-title`)} class="truncate">{row.title}</Text>
                      {row.subagent ? (
                        <Text testID={id(`row-${row.id}-subagent`)} class="truncate text-[12.5px] leading-[18px] text-muted-foreground">
                          {subagentLabel(row)}
                        </Text>
                      ) : null}
                    </View>
                    {row.id === props.value ? <Icon name="check" testID={id(`row-${row.id}-check`)} class="ms-auto size-4 shrink-0 text-muted-foreground" /> : null}
                  </>
                );
              }}
            />
          </View>
          {moreHint() ? (
            <Text testID={id("more")} class="shrink-0 px-3 py-2 text-[12.5px] leading-[18px] text-muted-foreground">
              {moreHint()}
            </Text>
          ) : null}
        </View>
      </DropdownMenu>
    );
  };
}
