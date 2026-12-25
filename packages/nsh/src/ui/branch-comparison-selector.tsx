import { batch, cleanup, computed, keymap, platform, signal, Text, View, windowSize } from "nsh";
import type { CommandRef } from "nsh/base";

import { branchRefLabel } from "@/components/views/git/baseBranch";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import type { TabletLayout } from "@/lib/device";

import { t } from "../lib/i18n";
import { Command } from "./command";
import type { CommandListItem } from "./command";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { DropdownTriggerEdges, dropdownTriggerVariants, SHEET_TRIGGER_FILL } from "./dropdown-trigger/dropdown-trigger";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { rowTooltip } from "./row-tooltip";

export type BranchComparisonSelectorProps = {
  branches: readonly string[];
  defaultBranches?: Readonly<Record<string, string>>;
  primaryRemote?: string | null;
  currentBranch: string | null;
  base: string | null;
  onSelect: (ref: string) => void;
  automatic?: boolean;
  onSelectAutomatic?: () => void;
  mobile?: boolean;
  tabletLayout?: Pick<TabletLayout, "enabled">;
  defaultOpen?: boolean;
  testID?: string;
};

const AUTOMATIC = "automatic";

function BranchPicker(props: {
  items: CommandListItem[];
  mobile?: boolean;
  sheet: boolean;
  separateAutomatic: boolean;
  search: string;
  onSearch: (search: string) => void;
  onSelect: (ref: string) => void;
  onClose: () => void;
  testID?: string;
}) {
  let command: CommandRef | undefined;
  let highlight: string | null = null;
  let unbind: (() => void) | undefined;
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);

  const bind = () => {
    if (unbind) return;
    const highlightAt = (index: number) => {
      const item = props.items[Math.max(0, Math.min(props.items.length - 1, index))];
      if (item) command?.highlight(item.id);
    };
    const move = (delta: number) => {
      const current = Math.max(0, props.items.findIndex((item) => item.id === highlight));
      highlightAt(current + delta);
    };
    const directions = { ...DROPDOWN_NAVIGATION_KEYS, "ctrl+j": "down", "ctrl+k": "up" };
    const adjacent = Object.fromEntries(Object.entries(directions).map(([chord, direction]) => [
      chord, () => move(direction === "down" ? 1 : -1),
    ]));
    const bindings = {
      ...adjacent,
      "cmd+down": () => highlightAt(props.items.length - 1),
      "cmd+up": () => highlightAt(0),
      "alt+down": () => move(1),
      "alt+up": () => {
        if (props.separateAutomatic) highlightAt(0);
        else move(-1);
      },
    };
    unbind = keymap.bind(bindings, { when: "always", forFocus: true, overFocused: true, repeat: true });
  };

  const height = () => {
    const viewport = windowSize().height;
    const maxList = Math.max(0, Math.min(600, viewport - 160, props.mobile ? Math.min(viewport * 0.45, 384) : Infinity));
    const rows = props.items.length * (props.mobile ? 44 : 30);
    return 32 + Math.min(maxList, rows + (rows === 0 ? 68 : 0) + (props.separateAutomatic ? 16 : 8));
  };
  const searchLabel = () => t("gitView.branch.searchPlaceholder");
  return (
    <View class="w-full min-h-0 shrink" style={{ height: height() }} onFocusIn={bind} onFocusOut={release}>
      <Command
        testID={props.testID}
        items={props.items}
        shouldFilter={false}
        autoFocus={!props.sheet}
        query={props.search}
        onQueryChange={props.onSearch}
        onSelect={props.onSelect}
        onCancel={props.onClose}
        ref={(ref) => { command = ref; }}
        onHighlightChange={(id) => { highlight = id; }}
        placeholder={searchLabel()}
        accessibilityLabel={searchLabel()}
        empty={t("gitView.branch.empty")}
        listClass={props.items.length > 0 ? "p-1 pr-2.5" : undefined}
        groupClass="h-0"
        renderGroup={() => null}
        separatorClass="h-2"
        renderItem={(item) => (
          <View
            class={`min-w-0 flex-1 flex-row items-center gap-2 ${props.mobile ? "min-h-8" : ""}`}
            tooltip={item.id === AUTOMATIC || props.sheet ? undefined : rowTooltip(<Text>{item.id}</Text>, { side: "bottom" })}
          >
            <Text
              class={`min-w-0 flex-1 truncate text-start ${item.id === AUTOMATIC ? "" : "rtl:text-right"}`}
              style={item.id === AUTOMATIC ? undefined : { writingDirection: "ltr" }}
            >
              {item.label}
            </Text>
            {item.checked ? (
              <Icon name="check" testID={props.testID ? `${props.testID}-${item.id}-check` : undefined} class="size-3.5 text-muted-foreground" />
            ) : null}
          </View>
        )}
      />
    </View>
  );
}

export function BranchComparisonSelector(props: BranchComparisonSelectorProps) {
  const open = signal((props.defaultOpen ?? false) && Boolean(props.currentBranch));
  const search = signal("");
  const mobile = () => props.mobile ?? false;
  const sheet = () => mobile() && !(props.tabletLayout?.enabled ?? (platform.idiom === "pad" || Math.min(windowSize().width, windowSize().height) >= 600));
  const title = () => t("gitView.pr.field.baseBranch");
  const label = () => props.base ? branchRefLabel(props.base) : title();
  const changeOpen = (next: boolean) => {
    if (next && !props.currentBranch) return;
    batch(() => {
      open.set(next);
      if (!next) search.set("");
    });
  };
  const close = () => changeOpen(false);

  const showAutomatic = () => Boolean(props.onSelectAutomatic) && !search().trim();
  const items = computed(() => {
    if (!open()) return [];
    const { branches, currentBranch, primaryRemote, defaultBranches, base, automatic } = props;
    const remoteDefault = primaryRemote && defaultBranches?.[primaryRemote];
    const primaryDefault = remoteDefault ? `remotes/${primaryRemote}/${remoteDefault}` : null;
    const ranked = rankByQuery(
      [...new Set(branches)]
        .filter((name) => name !== currentBranch)
        .sort((a, b) => Number(b === primaryDefault) - Number(a === primaryDefault) || (a < b ? -1 : a > b ? 1 : 0))
        .map((name) => ({
          id: name.startsWith("remotes/") ? `refs/${name}` : `refs/heads/${name}`,
          label: branchRefLabel(name),
          group: "",
        })),
      search(),
      (branch) => [branch.label],
    ).map((branch) => ({ ...branch, checked: !automatic && (branch.id === base || branch.label === base) }));
    return showAutomatic()
      ? [{ id: AUTOMATIC, label: t("gitView.branch.comparisonBaseAutomatic"), checked: automatic === true }, ...ranked]
      : ranked;
  });

  const select = (ref: string) => {
    if (!open() || !props.currentBranch) return;
    if (ref === AUTOMATIC) props.onSelectAutomatic?.();
    else props.onSelect(ref);
    close();
  };

  const trigger = () => (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={title()}
      accessibilityState={{ disabled: !props.currentBranch, expanded: open() }}
      disabled={!props.currentBranch}
      onPress={sheet() ? () => changeOpen(true) : undefined}
      tooltip={!sheet() && !open() ? rowTooltip(
        <Text>{props.base ? t("contextTooltips.diff.branchCompared", { branch: label() }) : t("contextTooltips.diff.branchChoose")}</Text>,
        { side: "bottom" },
      ) : undefined}
      class={`${dropdownTriggerVariants({ size: mobile() ? "mobile" : "default" })} min-w-0 max-w-48 px-2.5 font-medium active:bg-dropdown-trigger-bg-open active:from-transparent ${sheet() ? `${SHEET_TRIGGER_FILL} aria-expanded:hover:from-transparent aria-expanded:hover:bg-dropdown-trigger-bg-hover aria-expanded:active:bg-dropdown-trigger-bg-open` : "aria-expanded:hover:bg-dropdown-trigger-bg-open"}`}
    >
      <DropdownTriggerEdges />
      <Icon name="git-branch" class="size-3.5 text-muted-foreground" />
      <Text class="min-w-0 shrink truncate">{label()}</Text>
      <Icon name="arrow-down-s" class="size-3.5 text-muted-foreground" />
    </View>
  );

  const picker = () => open() ? (
    <BranchPicker
      testID={props.testID ? `${props.testID}-picker` : undefined}
      items={items()}
      mobile={mobile()}
      sheet={sheet()}
      separateAutomatic={showAutomatic()}
      search={search()}
      onSearch={(value) => search.set(value)}
      onSelect={select}
      onClose={close}
    />
  ) : null;

  return () => sheet() ? (
    <>
      {trigger()}
      <MobileOverlayPanel
        testID={props.testID ? `${props.testID}-sheet` : undefined}
        open={open()}
        title={title()}
        closeLabel={t("dialog.common.actions.close")}
        onClose={close}
      >
        {picker()}
      </MobileOverlayPanel>
    </>
  ) : (
    <DropdownMenu
      testID={props.testID ? `${props.testID}-menu` : undefined}
      trigger={trigger()}
      open={open()}
      onOpenChange={changeOpen}
      align="start"
      contentClass={`w-[${Math.min(288, Math.max(128, windowSize().width - 32))}px] p-0`}
    >
      {picker()}
    </DropdownMenu>
  );
}
