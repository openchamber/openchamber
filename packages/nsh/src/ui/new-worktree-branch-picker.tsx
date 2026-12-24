import { batch, cleanup, computed, effect, keymap, signal, Text, View } from "nsh";
import type { ScrollEvent, ScrollRef } from "nsh";
import type { CommandRef } from "nsh/base";
import { rankBranchesForQuery } from "@/lib/worktrees/branchSearch";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Command } from "./command";
import type { CommandListItem } from "./command";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { DropdownTrigger } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSearch, MobileSheetSection } from "./mobile-sheet-list/mobile-sheet-list";
import { ScrollableOverlay } from "./scrollable-overlay";

export type PickedBranch = { value: string; label: string };

type BranchSection = { heading: string; branches: PickedBranch[] };

const RENDER_STEP = 200;
const LIST_END_MARGIN = 200;

export type NewWorktreeBranchPickerProps = {
  value: string;
  placeholder: string;
  title: string;
  localBranches: string[];
  remoteBranches: string[];
  remoteDefaults?: readonly string[];
  isLoading: boolean;
  isMobile: boolean;
  disabled?: boolean;
  onSelect: (branch: PickedBranch) => void;
  testID?: string;
};

export function NewWorktreeBranchPicker(props: NewWorktreeBranchPickerProps) {
  const open = signal(false);
  const query = signal("");
  const triggerWidth = signal(256);
  const renderLimit = signal(RENDER_STEP);
  let mobileScroll: ScrollRef | undefined;
  let lastGrownHeight = 0;
  let command: CommandRef | undefined;
  let highlighted: string | null = null;
  let releaseNavigation: (() => void) | undefined;

  const searching = () => query().trim().length > 0;
  const sections = computed((): BranchSection[] => {
    if (!open()) return [];
    const ranked = rankBranchesForQuery({
      localBranches: props.localBranches,
      remoteBranches: props.remoteBranches,
      remoteDefaults: props.remoteDefaults,
      query: query(),
    });
    if (searching()) {
      return ranked.matching.length > 0
        ? [{ heading: t("session.newWorktree.matchingBranches"), branches: ranked.matching.map(({ value, label }) => ({ value, label })) }]
        : [];
    }
    const remote = (branch: string): PickedBranch => ({ value: `remotes/${branch}`, label: branch });
    return [
      { heading: t("session.newWorktree.defaultBranches"), branches: ranked.remoteDefaults.map(remote) },
      { heading: t("session.newWorktree.localBranches"), branches: ranked.otherLocal.map((branch) => ({ value: branch, label: branch })) },
      { heading: t("session.newWorktree.remoteBranches"), branches: ranked.otherRemote.map(remote) },
    ].filter((section) => section.branches.length > 0);
  });
  const branches = computed(() => sections().flatMap((section) => section.branches));
  const byValue = computed(() => new Map(branches().map((branch) => [branch.value, branch])));
  const mobileSections = computed(() => {
    let remaining = renderLimit();
    return sections().flatMap((section) => {
      if (remaining <= 0) return [];
      const branches = section.branches.slice(0, remaining);
      remaining -= branches.length;
      return [{ ...section, branches }];
    });
  });
  const longMobileList = () => props.localBranches.length + props.remoteBranches.length
    + (props.remoteDefaults?.length ?? 0) > RENDER_STEP;
  const growAtEnd = ({ offset, size, contentSize }: ScrollEvent) => {
    if (open() && !status() && renderLimit() < branches().length && contentSize.height !== lastGrownHeight
      && contentSize.height - size.height - offset.y <= LIST_END_MARGIN) {
      lastGrownHeight = contentSize.height;
      renderLimit.set(renderLimit() + RENDER_STEP);
    }
  };

  const stopNavigation = () => {
    releaseNavigation?.();
    releaseNavigation = undefined;
  };
  cleanup(stopNavigation);
  effect(() => {
    if (props.isMobile) stopNavigation();
  });
  const changeOpen = (next: boolean) => {
    if (next && props.disabled) return;
    if (!next) {
      stopNavigation();
      highlighted = null;
      lastGrownHeight = 0;
      mobileScroll = undefined;
    }
    batch(() => {
      open.set(next);
      if (!next) {
        query.set("");
        renderLimit.set(RENDER_STEP);
      }
    });
  };
  const changeQuery = (next: string) => {
    lastGrownHeight = 0;
    batch(() => {
      query.set(next);
      renderLimit.set(RENDER_STEP);
    });
    mobileScroll?.scrollTo({ y: 0, animated: false });
  };
  const choose = (branch: PickedBranch) => {
    if (!open()) return;
    props.onSelect(branch);
    changeOpen(false);
  };

  const status = computed((): string | null => {
    const noBranches = props.localBranches.length === 0 && props.remoteBranches.length === 0;
    return props.isLoading
      ? t("session.newWorktree.loadingBranches")
      : noBranches
        ? t("session.newWorktree.noBranchesFound")
        : searching() && sections().length === 0
          ? t("session.newWorktree.noMatchingBranches")
          : null;
  });
  const commandItems = computed((): CommandListItem[] => status()
    ? []
    : sections().flatMap((section) => section.branches.map((branch) => ({
      id: branch.value,
      label: branch.label,
      group: section.heading,
    }))));
  const commandHeight = () => {
    if (status()) return 100;
    const groups = sections().length;
    return Math.min(384, 32 + groups * 38 + Math.max(0, groups - 1) + commandItems().length * 30);
  };
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const searchPlaceholder = () => t("session.newWorktree.searchBranches");
  const triggerName = () => props.value || props.placeholder;

  const bindNavigation = () => {
    if (releaseNavigation || !open()) return;
    const move = (direction: "down" | "up") => {
      const list = status() ? [] : branches();
      if (list.length === 0) return;
      const at = list.findIndex((branch) => branch.value === highlighted);
      const next = at < 0 ? 0 : direction === "down" ? Math.min(list.length - 1, at + 1) : Math.max(0, at - 1);
      command?.highlight(list[next].value);
    };
    const jumpGroup = (direction: "down" | "up") => {
      if (status()) return;
      const groups = sections();
      const index = groups.findIndex(({ branches }) => branches.some(({ value }) => value === highlighted));
      const branch = index < 0 ? undefined : groups[index + (direction === "down" ? 1 : -1)]?.branches[0];
      if (branch) command?.highlight(branch.value);
      else move(direction);
    };
    const vimKeys = Object.fromEntries(
      Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([keystroke, direction]) => [keystroke, () => move(direction)]),
    );
    releaseNavigation = keymap.bind({
      ...vimKeys,
      "ctrl+j": () => move("down"),
      "ctrl+k": () => move("up"),
      "alt+down": () => jumpGroup("down"),
      "alt+up": () => jumpGroup("up"),
      "meta+down": () => {
        const last = status() ? undefined : branches().at(-1);
        if (last) command?.highlight(last.value);
      },
      "meta+up": () => {
        const first = status() ? undefined : branches()[0];
        if (first) command?.highlight(first.value);
      },
    }, { when: "always", forFocus: true, overFocused: true, repeat: true });
  };

  const triggerLabel = () => (
    <Text testID={id("label")} class={cx("min-w-0 shrink truncate", props.value ? "text-surface-elevated-foreground" : "text-muted-foreground")}>
      {triggerName()}
    </Text>
  );

  const mobileRows = () => {
    const message = status();
    return message ? (
      <Text testID={id("status")} class="px-2 py-8 text-center text-[12.5px] leading-[18px] text-muted-foreground">
        {message}
      </Text>
    ) : mobileSections().map((section) => (
      <MobileSheetSection testID={id(`section-${section.heading}`)} title={section.heading}>
        {section.branches.map((branch) => (
          <MobileSheetRow
            testID={id(`row-${branch.value}`)}
            rowTestID={id(`row-${branch.value}-surface`)}
            label={branch.label}
            selected={props.value === branch.value}
            onPress={() => choose(branch)}
          />
        ))}
      </MobileSheetSection>
    ));
  };

  return () => {
    if (props.isMobile) {
      return (
        <View class="w-full">
          <Button
            testID={props.testID}
            variant="outline"
            size="sm"
            disabled={props.disabled === true}
            accessibilityLabel={triggerName()}
            onPress={() => changeOpen(true)}
            class="h-8 w-full justify-between px-2"
          >
            {triggerLabel()}
            <Icon name="git-branch" class="h-4 w-4 text-muted-foreground" />
          </Button>
          <MobileOverlayPanel
            testID={id("dialog")}
            open={open()}
            title={props.title}
            closeLabel={t("dialog.common.actions.close")}
            onClose={() => changeOpen(false)}
            scrollContent={!longMobileList()}
            subheader={
              <MobileSheetSearch
                testID={id("search")}
                value={query()}
                onChange={changeQuery}
                placeholder={searchPlaceholder()}
              />
            }
          >
            {open() && (longMobileList() ? (
              <ScrollableOverlay
                testID={id("scroll")}
                outerClass="flex-1 -me-[6px]"
                useScrollShadow
                scrollShadowSurfaceClass="bg-surface-elevated"
                ref={(ref) => { mobileScroll = ref; }}
                onScroll={growAtEnd}
              >
                {mobileRows()}
              </ScrollableOverlay>
            ) : mobileRows())}
          </MobileOverlayPanel>
        </View>
      );
    }
    return (
      <View class="w-full" onLayout={({ bounds }) => triggerWidth.set(bounds.size.width)}>
        <DropdownMenu
          portalToBody
          open={open()}
          onOpenChange={changeOpen}
          trigger={
            <DropdownTrigger
              testID={props.testID}
              size="default"
              disabled={props.disabled === true}
              expanded={open()}
              accessibilityLabel={triggerName()}
              class="w-full max-w-full"
            >
              {triggerLabel()}
            </DropdownTrigger>
          }
          align="start"
          sideOffset={6}
          contentClass="max-h-[384px] min-w-[256px] flex-col overflow-hidden p-0"
        >
          {open() ? (
            <View
              class="min-h-0 shrink flex-col"
              style={{ width: Math.max(256, triggerWidth()), height: commandHeight() }}
              onFocusIn={bindNavigation}
              onFocusOut={stopNavigation}
            >
              <Command
                testID={id("command")}
                ref={(ref) => { command = ref; }}
                items={commandItems()}
                shouldFilter={false}
                autoFocus
                placeholder={searchPlaceholder()}
                accessibilityLabel={searchPlaceholder()}
                empty={status() ?? ""}
                query={query()}
                onQueryChange={changeQuery}
                renderItem={(item) => (
                  <Text testID={id(`command-${item.id}-label`)} class="min-w-0 shrink break-all">{item.label}</Text>
                )}
                onHighlightChange={(next) => { highlighted = next; }}
                onSelect={(value) => {
                  const branch = byValue().get(value);
                  if (branch) choose(branch);
                }}
                onCancel={() => changeOpen(false)}
              />
            </View>
          ) : null}
        </DropdownMenu>
      </View>
    );
  };
}
