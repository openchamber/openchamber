import { cleanup, effect, inputModality, keymap, signal, Text, View } from "nsh";
import type { ViewRef } from "nsh";
import { MenuItem } from "nsh/base";

import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import type { ChangeRequestTerm } from "@/lib/source-control/providers/descriptor";
import type { PendingDiffScope } from "@/stores/useUIStore";

import { locale, t } from "../lib/i18n";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS, nextNavigableItem } from "./dropdown-menu/dropdown-navigation";
import { Icon } from "./icon";
import { TOOLTIP_DELAY, TooltipContent } from "./tooltip";

export type ChangeScopeSelectorProps = {
  scope: PendingDiffScope;
  historicalTurn?: { count: number | null } | null;
  workingCount: number;
  stagedCount: number;
  turnCount: number | null;
  branchCount: number | null;
  commitCount: number | null;
  prCount: number | null;
  showCommitOption: boolean;
  showBranchOption: boolean;
  hideStagedOption?: boolean;
  hideTriggerCount?: boolean;
  changeRequestTerm: ChangeRequestTerm;
  onScopeChange?: (scope: PendingDiffScope) => void;
  defaultOpen?: boolean;
  testID?: string;
};

type Option = PendingDiffScope | "historical-turn";

export function ChangeScopeSelector(props: ChangeScopeSelectorProps) {
  const open = signal(props.defaultOpen ?? false);
  const tooltipOpen = signal(false);
  let tooltipTimer: ReturnType<typeof setTimeout> | undefined;
  const closeTooltip = () => {
    clearTimeout(tooltipTimer);
    tooltipOpen.set(false);
  };
  cleanup(closeTooltip);

  const value = (): Option => props.scope === "turn" && props.historicalTurn ? "historical-turn" : props.scope;
  const count = (option: Option) => {
    switch (option) {
      case "historical-turn": return props.historicalTurn?.count ?? null;
      case "turn": return props.turnCount;
      case "working": return props.workingCount;
      case "staged": return props.stagedCount;
      case "commit": return props.commitCount;
      case "branch": return props.branchCount;
      case "pr": return props.prCount;
    }
  };
  const label = (option: Option) => {
    locale();
    switch (option) {
      case "historical-turn": return t("diffView.scope.earlierTurn");
      case "turn": return t("diffView.scope.lastTurn");
      case "working": return t("diffView.scope.changed");
      case "staged": return t("diffView.scope.staged");
      case "commit": return t("commitComparison.mode");
      case "branch": return t("diffView.scope.branch");
      case "pr": {
        const key = changeRequestCopy("session.githubIntegration.tabs.pullRequests", props.changeRequestTerm);
        if (key === "gitView.mr.comparison.mode" || key === "gitView.change.comparison.mode") return t(key);
        return t("session.githubIntegration.tabs.pullRequests");
      }
    }
  };
  const triggerText = () => {
    const option = value();
    const total = count(option);
    return total === null || props.hideTriggerCount ? label(option) : `${label(option)}: ${total}`;
  };
  const options = (): Option[] => {
    const items: Option[] = ["turn", "working"];
    if (value() === "historical-turn") items.unshift("historical-turn");
    if (!props.hideStagedOption) items.push("staged");
    if (props.showCommitOption) items.push("commit");
    if (props.showBranchOption) items.push("branch");
    if (props.showCommitOption) items.push("pr");
    return items;
  };

  const rows = new Map<Option, ViewRef>();
  const focused = signal<Option | null>(null);
  effect(() => {
    if (!open()) return;
    const bindings = Object.fromEntries(Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([key, direction]) => [
      key,
      () => {
        const items = options().map((option) => ({ option, level: 0, disabled: () => !rows.has(option) }));
        const next = nextNavigableItem(items, items.find(({ option }) => option === focused()) ?? null, direction, 0);
        if (next) rows.get(next.option)?.focus();
      },
    ]));
    return keymap.bind(bindings, { when: "always", overFocused: true });
  });

  const setOpen = (next: boolean) => {
    if (next) closeTooltip();
    else focused.set(null);
    open.set(next);
  };
  const triggerLabel = () => {
    locale();
    return t("diffView.scope.selectorAria");
  };
  const tooltipLabel = () => {
    locale();
    return t("contextTooltips.diff.scope");
  };

  return (
    <DropdownMenu
      open={open()}
      onOpenChange={setOpen}
      align="start"
      contentClass="w-40"
      trigger={
        <View
          testID={props.testID}
          role="button"
          accessibilityLabel={triggerLabel()}
          class="flex-row h-7 max-[1025px]:pointer-coarse:min-h-9 min-w-0 max-w-full items-center gap-1.5 rounded-[7px] px-2 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-semibold text-foreground hover:bg-interactive-hover focus-visible:bg-interactive-hover"
          onMouseEnter={() => {
            if (open()) return;
            clearTimeout(tooltipTimer);
            tooltipTimer = setTimeout(() => tooltipOpen.set(true), TOOLTIP_DELAY);
          }}
          onMouseLeave={closeTooltip}
          onPressDown={closeTooltip}
          onFocus={() => {
            if (inputModality() !== "pointer") tooltipOpen.set(true);
          }}
          onBlur={closeTooltip}
          tooltip={
            <TooltipContent
              testID={props.testID ? `${props.testID}-tooltip` : undefined}
              side="bottom"
              sideOffset={6}
              open={tooltipOpen()}
              onOpenChange={(next) => {
                if (!next) closeTooltip();
              }}
            >
              <Text>{tooltipLabel()}</Text>
            </TooltipContent>
          }
        >
          <Text class="min-w-0 shrink truncate whitespace-nowrap">{triggerText()}</Text>
          <Icon name="arrow-down-s" class="size-4 shrink-0 opacity-60 text-foreground" />
        </View>
      }
    >
      <View role="group">
        {options().map((option) => {
          const id = props.testID ? `${props.testID}-${option}` : undefined;
          const countText = () => String(count(option) ?? "…");
          cleanup(() => rows.delete(option));
          return (
            <View
              onFocusIn={() => focused.set(option)}
              onFocusOut={() => {
                if (focused() === option) focused.set(null);
              }}
            >
              <MenuItem
                ref={(node) => { rows.set(option, node); }}
                testID={id}
                role="menuitemradio"
                checked={value() === option}
                accessibilityLabel={`${label(option)} ${countText()}`}
                closeOnSelect={option !== "historical-turn"}
                onSelect={() => {
                  if (option === "historical-turn") return;
                  props.onScopeChange?.(option);
                }}
                class="relative group flex-row items-start rounded-[9px] py-1 ps-2 pe-8 text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] hover:bg-interactive-hover focus:bg-interactive-hover"
                indicatorClass="pointer-events-none absolute end-2 top-1 size-3.5 items-center justify-center opacity-0 checked:opacity-100"
                indicator={<Icon name="check" class="size-3 text-surface-elevated-foreground" />}
              >
                <View class="flex-1 min-w-0 flex-row items-center justify-between gap-3">
                  <Text testID={id ? `${id}-label` : undefined} class="shrink">{label(option)}</Text>
                  <Text testID={id ? `${id}-count` : undefined} class="shrink-0 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{countText()}</Text>
                </View>
              </MenuItem>
            </View>
          );
        })}
      </View>
    </DropdownMenu>
  );
}
