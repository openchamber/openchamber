import { cleanup, computed, effect, keymap, resource, signal, Text, View, windowSize } from "nsh";
import type { InputRef, JSX, ViewRef } from "nsh";
import { Input, Popover } from "nsh/base";

import { rankByQuery } from "@/lib/search/fuzzySearch";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { DROPDOWN_MENU_POPUP_ENDING_CLASS, DROPDOWN_MENU_POPUP_STARTING_CLASS } from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { FLOATING_SHADOW } from "./elevation";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSearch } from "./mobile-sheet-list/mobile-sheet-list";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { TooltipContent } from "./tooltip";
import { takesTooltipPress } from "./tooltip-hold";

export type BoardChoice = {
  id: string;
  label: string;
  content: JSX.Element;
};

export type SourceBoardChoicePickerProps = {
  ariaLabel: string;
  searchPlaceholder: string;
  emptyText: string;
  selected: readonly string[];
  selectedChoices?: readonly BoardChoice[];
  loadChoices: () => Promise<BoardChoice[]>;
  onCommit: (ids: string[]) => void;
  busy: boolean;
  disabled?: boolean;
  sheet?: boolean;
  single?: boolean;
  defaultOpen?: boolean;
  testID?: string;
};

type ChoiceResult = { items: BoardChoice[] } | { message: string };

const POPUP = "max-h-80 origin-top-left rtl:origin-top-right transition duration-[251ms] ease-out motion-reduce:transition-opacity";
const ITEM = "relative max-w-full flex-row items-center gap-2 rounded-[9px] px-2 py-1.5 text-[12.5px] leading-[18px]";

export function SourceBoardChoicePicker(props: SourceBoardChoicePickerProps) {
  const disabled = () => props.busy || props.disabled === true;
  const open = signal(props.defaultOpen === true && !disabled());
  const query = signal("");
  const composing = signal(false);
  const focused = signal(false);
  const picked = signal<ReadonlySet<string>>(new Set(props.selected));
  const active = signal<string | null>(null);
  const rowRefs = new Map<string, ViewRef>();
  const activeRef = signal<ViewRef | null>(null);
  const listRef = signal<ViewRef | null>(null);
  let openedWith = [...props.selected];
  let searchRef: InputRef | undefined;

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const choices = resource(open, async (): Promise<ChoiceResult> => {
    try {
      return { items: await props.loadChoices() };
    } catch (error) {
      return { message: error instanceof Error ? error.message : String(error) };
    }
  });
  const answer = () => choices.loading() ? undefined : choices();
  const items = computed(() => {
    const result = answer();
    if (!result || !("items" in result)) return [];
    const listed = new Set(result.items.map(choice => choice.id));
    const all = props.single
      ? result.items
      : [...(props.selectedChoices ?? []).filter(choice => !listed.has(choice.id)), ...result.items];
    return query() ? rankByQuery(all, query(), choice => [choice.label]) : all;
  });
  const effectiveActive = computed(() => {
    const id = active();
    const shown = items();
    return id && shown.some(choice => choice.id === id) ? id : shown[0]?.id ?? null;
  });
  effect(() => { activeRef.set(rowRefs.get(effectiveActive() ?? "") ?? null); });
  const current = (choiceId: string) => props.single && !props.sheet
    ? props.selected.includes(choiceId)
    : picked().has(choiceId);

  const reset = () => {
    query.set("");
    active.set(null);
    composing.set(false);
  };
  const changeOpen = (next: boolean) => {
    if (next === open() || (next && disabled())) return;
    if (next) {
      openedWith = [...props.selected];
      picked.set(new Set(openedWith));
    }
    open.set(next);
    reset();
    if (next) return;
    const selected = props.selected;
    const edits = picked();
    const result = new Set(selected);
    for (const choiceId of edits) if (!openedWith.includes(choiceId)) result.add(choiceId);
    for (const choiceId of openedWith) if (!edits.has(choiceId)) result.delete(choiceId);
    if (result.size !== selected.length || selected.some(choiceId => !result.has(choiceId))) {
      props.onCommit([...result].sort());
    }
  };
  const pick = (choiceId: string) => {
    if (!open()) return;
    if (props.single) {
      open.set(false);
      reset();
      props.onCommit([choiceId]);
    } else {
      if (!props.sheet) active.set(choiceId);
      const next = new Set(picked());
      if (next.has(choiceId)) next.delete(choiceId);
      else next.add(choiceId);
      picked.set(next);
    }
  };
  const activate = (choiceId: string) => {
    active.set(choiceId);
    rowRefs.get(choiceId)?.reveal({ vertical: "nearest", animated: false });
  };
  const navigate = (step: "up" | "down" | "first" | "last") => {
    const rows = items();
    const index = rows.findIndex(choice => choice.id === effectiveActive());
    const next = step === "first" ? 0 : step === "last" ? rows.length - 1 : index + (step === "down" ? 1 : -1);
    const target = rows[next];
    if (target) activate(target.id);
  };
  effect(() => {
    if (!open() || props.sheet || !focused() || composing()) return;
    const options = { when: "always", forFocus: true, overFocused: true, repeat: true } as const;
    const releaseKeys = keymap.bind({
      up: () => navigate("up"),
      down: () => navigate("down"),
      ...Object.fromEntries(Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([key, step]) => [key, () => navigate(step)])),
      "ctrl+k": () => navigate("up"),
      "ctrl+j": () => navigate("down"),
      "alt+up": () => navigate("up"),
      "alt+down": () => navigate("down"),
      "cmd+up": () => navigate("first"),
      "cmd+down": () => navigate("last"),
      home: () => navigate("first"),
      end: () => navigate("last"),
    }, options);
    const releaseTab = keymap.bind({
      tab: () => changeOpen(false),
      "shift+tab": () => changeOpen(false),
    }, { when: "always", passThrough: true });
    return () => { releaseKeys(); releaseTab(); };
  });

  const status = () => {
    const result = answer();
    if (!result) return (
      <View testID={id("loading")} class="items-center px-3 py-6" accessibilityLiveRegion="polite">
        <Icon name="loader-4" class="size-4 animate-spin text-muted-foreground" />
      </View>
    );
    if ("message" in result) return (
      <View testID={id("error")} role="alert" class="px-3 py-4 text-[12.5px] leading-[18px] text-muted-foreground">
        <Text>{t("sourceBoard.choices.loadFailed")}</Text>
        <Text class="mt-1 break-words">{result.message}</Text>
      </View>
    );
    if (items().length === 0) return (
      <View testID={id("empty")} accessibilityLiveRegion="polite" class="px-3 py-6 text-center text-[13.5px] leading-[20px] text-muted-foreground">
        <Text>{props.emptyText}</Text>
      </View>
    );
    return null;
  };

  const trigger = (sheet: boolean, tooltip?: () => JSX.Element) => (
    <Button
      tooltip={tooltip?.()}
      testID={props.testID}
      variant="ghost"
      size="xs"
      accessibilityLabel={props.ariaLabel}
      disabled={disabled()}
      onPress={sheet ? () => changeOpen(true) : undefined}
      class={`${sheet ? "size-9" : "size-6 self-start"} shrink-0 px-0 text-muted-foreground hover:text-foreground ${FOCUS_FILL} ${!sheet && open() ? "bg-interactive-hover" : ""}`}
    >
      <View accessibilityElementsHidden class="size-3.5">
        <Icon name={props.busy ? "loader-4" : "pencil"} class={`size-3.5 ${props.busy ? "animate-spin" : ""}`} />
      </View>
    </Button>
  );

  const desktopRow = (choice: BoardChoice) => {
    let row: ViewRef | undefined;
    cleanup(() => {
      if (rowRefs.get(choice.id) !== row) return;
      rowRefs.delete(choice.id);
      if (activeRef() === row) activeRef.set(null);
    });
    return (
      <View
        ref={node => {
          row = node;
          rowRefs.set(choice.id, node);
          if (choice.id === effectiveActive()) activeRef.set(node);
        }}
        testID={id(`row-${choice.id}`)}
        role="option"
        accessibilityLabel={choice.label}
        accessibilityState={{ selected: effectiveActive() === choice.id, current: current(choice.id) || undefined }}
        focusable={false}
        onMouseMove={() => active.set(choice.id)}
        onPress={() => pick(choice.id)}
        class={`${ITEM} ${effectiveActive() === choice.id ? "bg-interactive-selection text-interactive-selection-foreground" : "text-surface-elevated-foreground hover:bg-interactive-hover"}`}
      >
        <View accessibilityElementsHidden class="size-4 shrink-0 items-center justify-center">
          {current(choice.id) ? <Icon name="check" testID={id(`row-${choice.id}-check`)} class="size-4 text-foreground" /> : null}
        </View>
        <View class="min-w-0 flex-1 flex-row items-center gap-2 truncate">
          {Object(choice.content) instanceof String ? <Text class="min-w-0 shrink truncate">{choice.content}</Text> : choice.content}
        </View>
      </View>
    );
  };

  return () => props.sheet ? (
    <>
      {trigger(true)}
      <MobileOverlayPanel
        testID={id("sheet")}
        open={open()}
        title={props.ariaLabel}
        closeLabel={t("dialog.common.actions.close")}
        onClose={() => changeOpen(false)}
        subheader={<MobileSheetSearch inputTestID={id("search")} value={query()} onChange={value => query.set(value)} placeholder={props.searchPlaceholder} />}
      >
        {status() ?? items().map(choice => (
          <MobileSheetRow
            testID={id(`row-${choice.id}`)}
            label={choice.label}
            selected={current(choice.id)}
            onPress={() => pick(choice.id)}
          />
        ))}
      </MobileOverlayPanel>
    </>
  ) : (
    <Popover
      open={open()}
      placement="bottom"
      align="start"
      offset={4}
      margin={8}
      closeOnEscape={!composing()}
      onOpenChange={({ open: next }) => {
        if (!next || !takesTooltipPress()) changeOpen(next);
      }}
      onOpen={() => searchRef?.focus()}
      popupClass={POPUP}
      popupStartingClass={DROPDOWN_MENU_POPUP_STARTING_CLASS}
      popupEndingClass={DROPDOWN_MENU_POPUP_ENDING_CLASS}
      trigger={
        trigger(false, () => (
          <TooltipContent side="top" sideOffset={6} testID={id("tooltip")} disabled={open()}>
            <Text>{props.ariaLabel}</Text>
          </TooltipContent>
        ))
      }
    >
      <View
        testID={id("popup")}
        role="dialog"
        accessibilityLabel={props.ariaLabel}
        class={`relative max-h-80 min-h-0 rounded-xl bg-oc-glass-popover text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`}
        style={{ width: Math.max(0, Math.min(288, windowSize().width - 32)) }}
      >
        <View class="h-8 shrink-0 flex-row items-center gap-2 border-b border-border px-3">
          <Icon name="search" class="size-4 shrink-0 opacity-50" />
          <Input
            ref={node => { searchRef = node; }}
            testID={id("search")}
            role="combobox"
            accessibilityLabel={props.searchPlaceholder}
            accessibilityState={{ expanded: true }}
            accessibilityControls={listRef()}
            accessibilityActiveDescendant={activeRef()}
            class="h-8 min-w-0 flex-1 rounded-lg bg-transparent px-0 text-[12.5px] leading-[18px] placeholder:text-muted-foreground"
            value={query()}
            placeholder={props.searchPlaceholder}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            autoFocus
            submitBehavior="submit"
            onChange={({ value }) => { query.set(value); active.set(null); }}
            onSubmit={() => {
              const choiceId = effectiveActive();
              if (!composing() && choiceId !== null) pick(choiceId);
            }}
            onFocus={() => focused.set(true)}
            onBlur={() => { focused.set(false); composing.set(false); }}
            onCompositionChange={({ composing: next }) => composing.set(next)}
          />
        </View>
        <View
          ref={node => listRef.set(node)}
          testID={id("list")}
          role="listbox"
          accessibilityLabel={props.ariaLabel}
          accessibilityActiveDescendant={activeRef()}
          class="min-h-0 shrink mr-1.5"
          style={{ maxHeight: Math.max(0, Math.min(600, windowSize().height - 160)) }}
        >
          {status() ?? (
            <OverlayScroll fitContent class="min-h-0 shrink" scrollClass="w-full" contentClass="w-full">
              {items().map(choice => desktopRow(choice))}
            </OverlayScroll>
          )}
        </View>
      </View>
    </Popover>
  );
}
