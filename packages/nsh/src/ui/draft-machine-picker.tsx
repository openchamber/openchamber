import { cleanup, effect, platform, signal, Text, View, windowSize } from "nsh";
import type { JSX, KeyEvent, ViewRef } from "nsh";

import type { DraftMachineOption, MachineTargetOption, MachineWorktreeOption } from "@/components/chat/composer/state/machineTargetOptions";
import type { CreateMachineWorktree } from "@/components/chat/composer/ui/MachineTargetItems";
import { matchesRankQuery, rankByQuery } from "@/lib/search/fuzzySearch";

import { t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { DROPDOWN_MENU_ORIGIN, MenuPopover } from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { FLOATING_SHADOW } from "./elevation";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSection } from "./mobile-sheet-list/mobile-sheet-list";
import { useHeightMorph, useWidthMorph } from "./motion/size-morph";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { TooltipContent } from "./tooltip";

export type DraftMachinePickerProps = {
  options: readonly DraftMachineOption[];
  selectedValue: string;
  selectedLabel: string;
  selectedUnavailable?: boolean;
  labelClassName: string;
  open: boolean;
  onOpenChange: (open: boolean, isKeydown: boolean) => void;
  onSelect: (machineId: string) => void;
  onAuto?: () => void;
  onKeyDown: (event: KeyEvent) => void;
  finalFocus: () => { focus: () => void } | boolean | null | undefined;
  popupSide?: "top" | "bottom";
  suspendGlobalShortcuts?: () => () => void;
  testID?: string;
};

const LABEL = "text-[13.5px] leading-[20px]";
const TYPEAHEAD_DELAY = 750;
const LONG_PRESS_DELAY = 600;
const TOOLTIP_DISMISS_DELAY = 1600;
const TOUCH = platform.idiom === "phone" || platform.idiom === "pad";
const OPEN_KEYS = ["arrowdown", "arrowup", "enter", "space"];
const POPUP_KEYS = [
  ...OPEN_KEYS, "escape", "home", "end", ...Object.keys(DROPDOWN_NAVIGATION_KEYS),
];

type MorphRef = { current: ViewRef | null };

const hasAuto = (options: readonly DraftMachineOption[], onAuto?: () => void) =>
  Boolean(onAuto && options.some((option) => !option.isLocal && !option.unavailable));

function UnavailableMark(props: { machine: string }) {
  return (
    <View role="image" accessibilityLabel={t("chat.chatInput.machines.unavailable", { machine: props.machine })} class="size-3.5 shrink-0">
      <Icon name="alert" class="size-3.5 text-status-warning" />
    </View>
  );
}

function MachineSelect(props: DraftMachinePickerProps) {
  const active = signal<string | null>(null);
  const listRef = signal<ViewRef | null>(null);
  const availableHeight = signal<number | undefined>(undefined);
  const heldTooltip = signal(false);
  const nodes = new Map<string, ViewRef>();
  const trigger: MorphRef = { current: null };
  const popup: MorphRef = { current: null };
  let autoButton: ViewRef | null = null;
  let autoFocused = false;
  let nextHighlight: string | null = null;
  let search = "";
  let searchFrom = 0;
  let lastTyped = 0;
  let tooltipTimer: number | undefined;
  let closeFocus: "keyboard" | "pointer" | "outside" = "pointer";

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const showAuto = () => hasAuto(props.options, props.onAuto);
  const clearTooltipTimer = () => {
    if (tooltipTimer !== undefined) clearTimeout(tooltipTimer);
    tooltipTimer = undefined;
  };
  const dismissHeldTooltip = () => {
    clearTooltipTimer();
    tooltipTimer = setTimeout(() => heldTooltip.set(false), TOOLTIP_DISMISS_DELAY);
  };
  cleanup(clearTooltipTimer);

  useHook(() => {
    useWidthMorph(trigger);
    return [props.selectedLabel, props.selectedUnavailable, props.labelClassName];
  });
  useHook(() => {
    useHeightMorph(popup);
    return [props.options, showAuto()];
  });

  effect(() => {
    if (props.open) {
      const release = props.suspendGlobalShortcuts?.();
      if (release) cleanup(release);
    }
  });

  const selectedOption = () => props.options.find((option) => option.id === props.selectedValue);
  const open = (highlight: string | null = selectedOption()?.id ?? null) => {
    nextHighlight = highlight;
    closeFocus = "pointer";
    props.onOpenChange(true, false);
  };
  const close = (reason: typeof closeFocus) => {
    closeFocus = reason;
    props.onOpenChange(false, reason === "keyboard");
  };
  const pick = (option: DraftMachineOption, reason: typeof closeFocus) => {
    props.onSelect(option.id);
    close(reason);
  };
  const auto = (reason: typeof closeFocus) => {
    close(reason);
    props.onAuto?.();
  };
  const highlight = (value: string | null) => {
    active.set(value);
    if (autoFocused) listRef()?.focus();
    if (value !== null) nodes.get(value)?.reveal({ vertical: "nearest", animated: false });
  };
  const typeahead = (event: KeyEvent) => {
    const { alt, control, platform } = event.modifiers;
    if (event.key.length !== 1 || alt || control || platform) return;
    const key = event.key.toLowerCase();
    const time = Date.now();
    if (time - lastTyped >= TYPEAHEAD_DELAY) search = "";
    if (!search && key === " ") return;
    const options = props.options;
    const cycle = search === key && options.every(({ label }) => label[0]?.toLowerCase() !== label[1]?.toLowerCase());
    if (!search || cycle) {
      const current = cycle ? active() ?? props.selectedValue : selectedOption()?.id ?? active();
      searchFrom = options.findIndex((option) => option.id === current) + 1;
    }
    search = cycle ? key : search + key;
    lastTyped = time;
    const match = [...options.slice(searchFrom), ...options.slice(0, searchFrom)]
      .find((option) => option.label.toLowerCase().startsWith(search));
    if (!match) {
      if (key !== " ") search = "";
      return;
    }
    if (props.open) highlight(match.id);
    else if (match.id !== props.selectedValue) props.onSelect(match.id);
  };

  const onTriggerKey = (event: KeyEvent) => {
    if (props.open) {
      onListKey(event);
      return;
    }
    closeFocus = "keyboard";
    props.onKeyDown(event);
    if (props.open) return;
    const typing = search && Date.now() - lastTyped < TYPEAHEAD_DELAY;
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || event.key === " " && !typing) {
      const options = props.options;
      open(selectedOption()?.id ??
        (event.key === "ArrowUp" ? options.at(-1)?.id : options[0]?.id) ?? null);
    } else {
      typeahead(event);
    }
  };

  const onListKey = (event: KeyEvent) => {
    if (!props.open) return;
    closeFocus = "keyboard";
    props.onKeyDown(event);
    if (!props.open) return;
    const { key, modifiers } = event;
    const navigationKey = key.toLowerCase();
    const navigation = modifiers.control && !modifiers.alt && !modifiers.shift && !modifiers.platform &&
      (navigationKey === "n" || navigationKey === "p")
      ? DROPDOWN_NAVIGATION_KEYS[`ctrl+${navigationKey}`] : undefined;
    const options = props.options;
    const index = autoFocused ? -1 : options.findIndex((option) => option.id === active());
    if (key === "Escape") close("keyboard");
    else if (key === "Tab") {
      if (!modifiers.shift && !autoFocused && showAuto()) autoButton?.focus();
      else close("outside");
    }
    else if (key === "ArrowDown" || navigation === "down") {
      highlight(options[Math.min(options.length - 1, index + 1)]?.id ?? null);
    } else if (key === "ArrowUp" || navigation === "up") {
      highlight(options[index < 0 ? options.length - 1 : Math.max(0, index - 1)]?.id ?? null);
    } else if (key === "Home" || key === "End") {
      highlight((key === "Home" ? options[0] : options.at(-1))?.id ?? null);
    } else if (key === "Enter" || key === " " && (!search || Date.now() - lastTyped >= TYPEAHEAD_DELAY)) {
      if (autoFocused && showAuto()) auto("keyboard");
      else if (index >= 0) pick(options[index], "keyboard");
    } else {
      typeahead(event);
    }
  };

  return (
    <MenuPopover
      open={props.open}
      placement={props.popupSide ?? "bottom"}
      align="start"
      offset={8}
      margin={8}
      closeOnEscape={false}
      onOpenChange={({ open: next, reason }) => {
        if (!next) close(reason === "pressOutside" ? "outside" : "pointer");
        else if (!heldTooltip()) open();
      }}
      onOpen={() => {
        search = "";
        lastTyped = 0;
        highlight(nextHighlight ?? selectedOption()?.id ?? null);
        nextHighlight = null;
        (showAuto() ? autoButton : listRef())?.focus();
      }}
      onClose={() => {
        search = "";
        const target = props.finalFocus();
        if (target && target !== true) target.focus();
        else if (target === false) trigger.current?.blur();
        else if (closeFocus !== "outside") trigger.current?.focus();
      }}
      onPosition={({ available }) => availableHeight.set(available.height)}
      popupClass={`overflow-visible transition duration-[251ms] ease-[cubic-bezier(0.26,0.2,0.13,1)] motion-reduce:transition-opacity ${DROPDOWN_MENU_ORIGIN[props.popupSide ?? "bottom"].start}`}
      popupStartingClass="opacity-0 scale-95"
      popupEndingClass="opacity-0 scale-95 duration-[110ms] ease-in"
      trigger={
        <View
          ref={(node) => { trigger.current = node; }}
          testID={props.testID}
          role="combobox"
          accessibilityLabel={props.selectedLabel}
          accessibilityState={{ expanded: props.open, hasPopup: true }}
          accessibilityControls={props.open ? listRef() : null}
          focusable
          captureKeys={props.open ? POPUP_KEYS : OPEN_KEYS}
          onKeyDown={onTriggerKey}
          delayLongPress={LONG_PRESS_DELAY}
          onPressDown={TOUCH ? () => {
            clearTooltipTimer();
            heldTooltip.set(false);
          } : undefined}
          onLongPress={TOUCH ? () => {
            heldTooltip.set(true);
            dismissHeldTooltip();
          } : undefined}
          onPressUp={TOUCH ? () => {
            if (heldTooltip()) dismissHeldTooltip();
          } : undefined}
          class={`h-7 min-h-7 w-fit shrink-0 flex-row items-center justify-between gap-1.5 overflow-hidden rounded-[7px] bg-transparent px-1.5 ${LABEL} text-surface-elevated-foreground antialiased`}
          tooltip={
            <TooltipContent testID={id("tooltip")} side="top" sideOffset={8} disabled={props.open} open={heldTooltip() ? true : undefined}>
              <Text>{props.selectedLabel}</Text>
            </TooltipContent>
          }
        >
          <Icon name="server" class="size-3.5 text-muted-foreground" />
          {props.labelClassName.split(/\s+/).includes("sr-only") ? null : (
            <Text class={`min-w-0 shrink whitespace-nowrap ${props.labelClassName}`} style={{ writingDirection: "auto" }}>
              {props.selectedLabel}
            </Text>
          )}
          {props.selectedUnavailable ? <UnavailableMark machine={props.selectedLabel} /> : null}
          <Icon name="arrow-down-s" class="size-4 text-muted-foreground opacity-50" />
        </View>
      }
    >
      <View
        ref={(node) => { popup.current = node; listRef.set(node); }}
        testID={id("popup")}
        role="listbox"
        accessibilityActiveDescendant={active() === null ? null : nodes.get(active() ?? "") ?? null}
        focusable
        captureKeys={POPUP_KEYS}
        onKeyDown={onListKey}
        class={`relative min-w-44 w-fit rounded-xl bg-oc-glass-popover text-surface-elevated-foreground antialiased backdrop-blur-[22px] dark:backdrop-blur-[26px] ${FLOATING_SHADOW}`}
        style={{ maxWidth: windowSize().width - 16, maxHeight: availableHeight() }}
      >
        <OverlayScroll fitContent class="shrink" scrollClass="min-w-0" contentClass="p-1 pr-2.5">
          <View role="group" accessibilityLabel={t("chat.chatInput.machines.section")}>
            <Text class="px-2 py-1.5 text-[12.5px] leading-[18px] text-muted-foreground">
              {t("chat.chatInput.machines.section")}
            </Text>
            {showAuto() ? (
              <View
                ref={(node) => { autoButton = node; }}
                testID={id("auto")}
                role="button"
                accessibilityLabel={t("chat.chatInput.machines.auto")}
                onFocus={() => { autoFocused = true; }}
                onBlur={() => { autoFocused = false; }}
                onPress={() => auto("pointer")}
                class={`flex-row w-full items-center gap-2 rounded-[7px] px-2 py-1.5 ${LABEL} hover:bg-interactive-hover focus-visible:bg-interactive-hover`}
              >
                <Icon name="shuffle" class="size-4 text-muted-foreground" />
                <Text>{t("chat.chatInput.machines.auto")}</Text>
              </View>
            ) : null}
            {props.options.map((option) => (
              <View
                ref={(node) => { nodes.set(option.id, node); }}
                testID={id(`item-${option.id}`)}
                role="option"
                accessibilityLabel={option.unavailable
                  ? `${option.label} ${t("chat.chatInput.machines.unavailable", { machine: option.label })}`
                  : option.label}
                accessibilityState={{ selected: option.id === props.selectedValue }}
                focusable={false}
                onPress={() => pick(option, "pointer")}
                onMouseEnter={() => {
                  active.set(option.id);
                  if (autoFocused) listRef()?.focus();
                }}
                onMouseLeave={() => { if (active() === option.id) active.set(null); }}
                class={`relative min-h-[2.125rem] max-w-[20rem] flex-row items-center gap-1.5 rounded-[9px] py-1.5 pe-8 ps-2 ${LABEL} hover:bg-interactive-hover ${active() === option.id ? "bg-interactive-hover" : ""}`}
              >
                <Icon name="server" class="size-3.5 text-muted-foreground" />
                <Text class="min-w-0 shrink truncate" style={{ writingDirection: "auto" }}>{option.label}</Text>
                {option.unavailable ? <UnavailableMark machine={option.label} /> : null}
                {option.id === props.selectedValue ? (
                  <View class="absolute end-2 size-3.5 items-center justify-center">
                    <Icon name="check" class="text-foreground" />
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        </OverlayScroll>
      </View>
    </MenuPopover>
  );
}

export function DraftMachinePicker(props: DraftMachinePickerProps) {
  return () => props.options.length ? <MachineSelect {...props} /> : null;
}

export type MobileDraftMachineSheetProps = {
  open: boolean;
  onClose: () => void;
  options: readonly DraftMachineOption[];
  selectedValue: string;
  onSelect: (machineId: string) => void;
  onAuto?: () => void;
  testID?: string;
};

export function MobileDraftMachineSheet(props: MobileDraftMachineSheetProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return () => props.options.length ? (
    <MobileOverlayPanel
      open={props.open}
      title={t("chat.chatInput.machines.section")}
      closeLabel={t("dialog.common.actions.close")}
      onClose={props.onClose}
      testID={props.testID}
    >
      {hasAuto(props.options, props.onAuto) ? (
        <MobileSheetRow
          icon="shuffle"
          testID={id("auto")}
          rowTestID={id("auto-row")}
          onPress={() => {
            props.onClose();
            props.onAuto?.();
          }}
          label={t("chat.chatInput.machines.auto")}
        />
      ) : null}
      {props.options.map((option) => (
        <MobileSheetRow
          testID={id(`item-${option.id}`)}
          rowTestID={id(`item-${option.id}-row`)}
          icon="server"
          selected={option.id === props.selectedValue}
          onPress={() => {
            props.onSelect(option.id);
            props.onClose();
          }}
          label={option.unavailable
            ? t("chat.chatInput.machines.unavailableShort", { machine: option.label })
            : option.label}
        />
      ))}
    </MobileOverlayPanel>
  ) : null;
}

export type MobileDraftRemoteBranchSectionsProps = {
  remoteRoot: string | null;
  remoteTarget: MachineTargetOption | null;
  machineLabel: string;
  unavailable?: boolean;
  worktrees: readonly MachineWorktreeOption[];
  onCreateWorktree?: CreateMachineWorktree;
  onClose: () => void;
  query: string;
  renderRow: (value: string, label: JSX.Element, key?: string, icon?: "git-branch" | "worktree") => JSX.Element;
  testID?: string;
};

export function MobileDraftRemoteBranchSections(props: MobileDraftRemoteBranchSectionsProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const create = (kind: "quick" | "custom") => {
    const { onCreateWorktree, remoteRoot, unavailable } = props;
    if (!onCreateWorktree || !remoteRoot || unavailable) return;
    props.onClose();
    onCreateWorktree(remoteRoot, kind);
  };
  return () => {
    const { remoteRoot, remoteTarget, machineLabel, unavailable, worktrees, onCreateWorktree, query, renderRow } = props;
    const label = remoteTarget?.label ?? machineLabel;
    return (
      <>
        {remoteRoot && matchesRankQuery([label], query) ? (
          <MobileSheetSection title={t("chat.chatInput.projectRoot")} testID={id("root")}>
            {renderRow(remoteRoot, (
              <>
                <Text class="truncate" style={{ writingDirection: "auto" }}>{label}</Text>
                {remoteTarget?.startsInWorktree ? (
                  <Text class="truncate font-normal text-[12px] leading-[17px] text-muted-foreground">
                    {t("chat.chatInput.machines.startsInWorktree", { machine: machineLabel })}
                  </Text>
                ) : null}
              </>
            ), undefined, "git-branch")}
          </MobileSheetSection>
        ) : null}
        <MobileSheetSection title={t("chat.chatInput.worktrees")} testID={id("worktrees")}>
          {remoteRoot && onCreateWorktree && !unavailable ? (
            <>
              <MobileSheetRow icon="flashlight" testID={id("quick")} onPress={() => create("quick")} label={t("chat.chatInput.worktreeQuick")} />
              <MobileSheetRow icon="worktree" testID={id("custom")} onPress={() => create("custom")} label={t("chat.chatInput.worktreeCustom")} />
            </>
          ) : null}
          {rankByQuery(worktrees, query, (option) => [option.label])
            .map((option) => renderRow(option.value, option.label, undefined, "worktree"))}
        </MobileSheetSection>
      </>
    );
  };
}
