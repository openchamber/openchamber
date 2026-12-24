import { batch, cleanup, computed, effect, keymap, platform, resource, Scroll, signal, Text, View, windowSize } from "nsh";
import type { ViewRef } from "nsh";
import { Input } from "nsh/base";
import type { CommandRef } from "nsh/base";

import { sanitizeBranchNameInput } from "@/components/views/git/branchName";
import { rankByQuery } from "@/lib/search/fuzzySearch";

import { t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { Command } from "./command";
import type { CommandListItem } from "./command";
import { DropdownMenu } from "./dropdown-menu/dropdown-menu";
import { DROPDOWN_NAVIGATION_KEYS } from "./dropdown-menu/dropdown-navigation";
import { Icon } from "./icon";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { MobileSheetRow, MobileSheetSearch, MobileSheetSection } from "./mobile-sheet-list/mobile-sheet-list";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { Tooltip } from "./tooltip";
import { takesTooltipPress } from "./tooltip-hold";
import { TooltipPressable } from "./tooltip-hold";

interface BranchInfo {
  ahead?: number;
  behind?: number;
}

export interface BranchSelectorProps {
  currentBranch: string | null | undefined;
  localBranches: string[];
  remoteBranches: string[];
  branchInfo: Record<string, BranchInfo> | undefined;
  currentBranchAhead?: number;
  onCheckout: (branch: string) => void;
  onCreate: (name: string) => Promise<void>;
  disabled?: boolean;
  directory: string;
  switchBlockedNotice?: string | null;
  isMobile?: boolean;
  getRecentBranches?: (directory: string) => string[];
  rememberRecentBranch?: (directory: string, branch: string) => string[];
  getGitUnpushedBranchCounts?: (directory: string, branches: string[]) => Promise<{ counts: Record<string, number> }>;
  defaultOpen?: boolean;
  defaultSearch?: string;
  defaultCreateBranchName?: string;
  creating?: boolean;
  testID?: string;
}

type BranchEntry = CommandListItem & { section?: "recent" | "local" | "remote" };
type CreateControl = "name" | "confirm" | "cancel";

const CAPTION = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const COUNT = new NumberFormat("en", { useGrouping: false });

function BlockedNotice(props: { notice: string; mobile?: boolean; testID?: string }) {
  return (
    <View testID={props.testID} class={`flex-row items-start gap-2 ${props.mobile ? "px-2 py-1" : "border-b border-oc-edge px-3 py-2"}`}>
      <Icon name="alert" class="mt-0.5 size-3.5 text-status-warning" />
      <Text class={`min-w-0 flex-1 text-muted-foreground ${CAPTION}`}>{props.notice}</Text>
    </View>
  );
}

const unpushedLabel = (count: number) => count === 1
  ? t("gitView.branch.unpushedSingle")
  : t("gitView.branch.unpushedPlural", { count });

function UnpushedCount(props: { count: number; testID?: string }) {
  const label = () => unpushedLabel(props.count);
  return (
    <Tooltip
      triggerClass={`shrink-0 flex-row items-center gap-1 rounded-full px-1.5 py-0.5 text-muted-foreground ${CAPTION}`}
      content={<Text>{label()}</Text>}
    >
      <View class="flex-row items-center gap-1" accessibilityLabel={label()}>
        <Icon name="arrow-up" class="size-3" />
        <Text testID={props.testID} accessibilityElementsHidden>{COUNT.format(props.count)}</Text>
      </View>
    </Tooltip>
  );
}

export function BranchSelector(props: BranchSelectorProps) {
  const mobile = () => props.isMobile ?? platform.idiom === "phone";
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const label = () => props.currentBranch || t("gitView.branch.detachedHead");
  const searchLabel = () => t("gitView.branch.searchPlaceholder");
  const newNameLabel = () => t("gitView.branch.newBranchPlaceholder");
  const confirmLabel = () => t("gitView.history.actions.createBranchConfirm");
  const cancelLabel = () => t("gitView.common.cancel");
  const open = signal(props.defaultOpen === true && !props.disabled);
  const search = signal(props.defaultSearch ?? "");
  const showCreate = signal(props.defaultCreateBranchName !== undefined);
  const newBranchName = signal(props.defaultCreateBranchName ?? "");
  const pendingCreate = signal(false);
  const createFocused = signal<CreateControl | null>(null);
  const composing = signal(false);
  const pinnedHeight = signal(0);
  const recentBranches = signal<string[]>([]);
  const creating = computed(() => pendingCreate() || props.creating === true);
  const sanitizedName = computed(() => sanitizeBranchNameInput(newBranchName()));
  const filteredLocal = computed(() => rankByQuery(props.localBranches, search(), branch => [branch]));
  const filteredRemote = computed(() => rankByQuery(props.remoteBranches, search(), branch => [branch]));
  const recentLocal = computed(() => recentBranches().filter(branch => props.localBranches.includes(branch)));
  let command: CommandRef | undefined;
  let highlighted: string | null = null;
  const createControls: Partial<Record<CreateControl, ViewRef>> = {};
  let focusTimer: number | undefined;
  let disposed = false;

  function clearFocusTimer() {
    if (focusTimer !== undefined) clearTimeout(focusTimer);
    focusTimer = undefined;
  }

  cleanup(() => {
    disposed = true;
    clearFocusTimer();
  });

  effect(() => {
    const { currentBranch, directory, getRecentBranches, rememberRecentBranch } = props;
    const stored = getRecentBranches?.(directory) ?? [];
    recentBranches.set(directory && currentBranch
      ? rememberRecentBranch?.(directory, currentBranch) ?? [currentBranch, ...stored.filter(branch => branch !== currentBranch)].slice(0, 5)
      : stored);
  });

  const counts = resource(
    () => {
      const read = props.getGitUnpushedBranchCounts;
      const branches = recentLocal().slice(0, 5);
      return open() && read && branches.length ? { read, directory: props.directory, branches } : null;
    },
    async ({ read, directory, branches }) => {
      try {
        return { directory, counts: (await read(directory, branches)).counts };
      } catch {
        return { directory, counts: {} };
      }
    },
  );
  const ahead = (branch: string) => {
    const result = counts();
    return (result?.directory === props.directory && recentLocal().includes(branch) ? result.counts[branch] : undefined)
      ?? (branch === props.currentBranch ? props.currentBranchAhead ?? 0 : 0);
  };

  function resetCreate() {
    clearFocusTimer();
    showCreate.set(false);
    newBranchName.set("");
    createFocused.set(null);
    composing.set(false);
  }

  function changeOpen(next: boolean) {
    if (next && props.disabled) return;
    batch(() => {
      open.set(next);
      if (!next) {
        search.set("");
        resetCreate();
      }
    });
  }

  effect(() => {
    if (props.disabled && open()) changeOpen(false);
  });

  function checkout(branch: string) {
    if (props.disabled || !open()) return;
    if (branch !== props.currentBranch) {
      const remembered = props.rememberRecentBranch?.(props.directory, branch);
      if (remembered) recentBranches.set(remembered);
      props.onCheckout(branch);
    }
    changeOpen(false);
  }

  function startCreate() {
    showCreate.set(true);
    clearFocusTimer();
    focusTimer = setTimeout(() => createControls.name?.focus(), 50);
  }

  function cancelCreate() {
    batch(resetCreate);
    command?.focus();
  }

  async function createBranch() {
    const name = sanitizedName();
    if (!name || creating() || composing() || !open() || props.disabled) return;
    pendingCreate.set(true);
    try {
      await props.onCreate(name);
      if (!disposed) changeOpen(false);
    } catch {
      return;
    } finally {
      if (!disposed) pendingCreate.set(false);
    }
  }

  const focusControl = (control: CreateControl) => ({
    ref: (view: ViewRef) => { createControls[control] = view; },
    onFocus: () => {
      clearFocusTimer();
      createFocused.set(control);
    },
    onBlur: () => {
      if (createFocused() === control) createFocused.set(null);
      if (control === "name") composing.set(false);
    },
  });

  effect(() => {
    const focused = createFocused();
    if (!focused) return;
    const tab = (step: number) => {
      const available: CreateControl[] = ["name"];
      if (!creating()) {
        if (sanitizedName()) available.push("confirm");
        available.push("cancel");
      }
      const next = available[available.indexOf(focused) + step];
      if (next) createControls[next]?.focus();
      else if (!creating()) command?.focus();
    };
    const bindings = { tab: () => tab(1), "shift+tab": () => tab(-1) };
    return keymap.bind(
      focused === "name" && !composing() ? { ...bindings, escape: cancelCreate } : bindings,
      { when: "always", forFocus: true, overFocused: true },
    );
  });

  const groups = computed(() => ({
    recent: t("gitView.branch.recentBranches"),
    local: t("gitView.branch.localBranches"),
    remote: t("gitView.branch.remoteBranches"),
  }));
  const entries = computed(() => {
    const items: BranchEntry[] = showCreate() ? [] : [{ id: "create", label: t("gitView.branch.create") }];
    const sections = { recent: recentLocal(), local: filteredLocal(), remote: filteredRemote() };
    for (const section of ["recent", "local", "remote"] as const) {
      const group = groups()[section];
      for (const branch of sections[section]) items.push({ id: `${section}-${branch}`, label: branch, group, section });
      if (sections[section].length === 0 && section !== "recent") {
        items.push({
          id: `${section}-empty`,
          label: section === "local" ? t("gitView.branch.noLocalBranches") : t("gitView.branch.noRemoteBranches"),
          group,
          disabled: true,
        });
      }
    }
    return items;
  });
  const entryById = computed(() => new Map(entries().map(item => [item.id, item])));
  const listLimit = () => Math.round(Math.max(0, Math.min(600, windowSize().height - 160, windowSize().height * 0.6 - 32)));

  function select(key: string) {
    const entry = entryById().get(key);
    if (!entry || entry.disabled || props.disabled || !open()) return;
    if (key === "create") startCreate();
    else checkout(entry.label);
  }

  function moveHighlight(step: number) {
    const available = entries().filter(item => !item.disabled);
    if (!available.length) return;
    const index = available.findIndex(item => item.id === highlighted);
    const next = index < 0 && step < 0 ? available.length - 1 : Math.max(0, Math.min(available.length - 1, index + step));
    command?.highlight(available[next].id);
  }

  const focusCommand = signal(false);
  effect(() => {
    if (!open() || !focusCommand()) return;
    return keymap.bind(Object.fromEntries(
      Object.entries(DROPDOWN_NAVIGATION_KEYS).map(([key, direction]) => [key, () => moveHighlight(direction === "down" ? 1 : -1)]),
    ), { when: "always", forFocus: true, overFocused: true, repeat: true });
  });

  const trigger = (isMobile: boolean) => (
    <Button
      testID={props.testID}
      variant="ghost"
      size="sm"
      class="min-w-0 max-w-full justify-start gap-1.5 px-2 py-1"
      disabled={props.disabled}
      accessibilityLabel={label()}
      onPress={isMobile ? () => changeOpen(true) : undefined}
    >
      <Icon name="git-branch" class={isMobile ? "text-muted-foreground" : "text-primary"} />
      <Text class="min-w-0 shrink truncate font-medium text-start">{label()}</Text>
      <Icon name="arrow-down-s" class="opacity-60" />
    </Button>
  );

  const row = (section: string, branch: string) => (
    <MobileSheetRow
      testID={id(`${section}-${branch}`)}
      rowTestID={id(`${section}-${branch}-frame`)}
      label={branch}
      selected={props.currentBranch === branch}
      accessibilityLabel={ahead(branch) > 0 ? `${branch} ${unpushedLabel(ahead(branch))}` : undefined}
      trailing={ahead(branch) > 0 ? (
        <View class="shrink-0 flex-row items-center gap-1">
          <Icon name="arrow-up" class="size-3 text-muted-foreground" />
          <Text testID={id(`${section}-${branch}-ahead`)} class={`font-normal text-muted-foreground ${CAPTION}`}>{COUNT.format(ahead(branch))}</Text>
        </View>
      ) : undefined}
      onPress={() => checkout(branch)}
    />
  );
  const currentBadge = (branch: string, key: string) => props.currentBranch === branch
    ? <Text testID={id(`${key}-current`)} class={`shrink-0 text-primary ${CAPTION}`}>{t("gitView.branch.currentBadge")}</Text>
    : null;
  const renderEntry = (item: CommandListItem) => {
    const entry = () => entryById().get(item.id);
    const branch = () => entry()?.label ?? item.label;
    const divergence = () => props.branchInfo?.[branch()];
    const divergenceLabel = () => {
      const aheadCount = divergence()?.ahead ?? 0;
      const behindCount = divergence()?.behind ?? 0;
      return aheadCount || behindCount ? t("gitView.sync.syncCounts", { ahead: aheadCount, behind: behindCount }) : null;
    };
    if (item.id === "create") {
      return <><Icon name="add" class="text-muted-foreground" /><Text>{t("gitView.branch.create")}</Text></>;
    }
    if (item.disabled) return <Text class="flex-1 text-center text-muted-foreground">{branch()}</Text>;
    if (entry()?.section === "recent") {
      return (
        <>
          <View class="min-w-0 flex-1 flex-row items-center gap-2">
            <Text testID={id(`${item.id}-label`)} class={`min-w-0 shrink truncate text-foreground ${LABEL}`} style={{ direction: "ltr" }}>{branch()}</Text>
            {ahead(branch()) > 0 ? <UnpushedCount testID={id(`${item.id}-ahead`)} count={ahead(branch())} /> : null}
          </View>
          {currentBadge(branch(), item.id)}
        </>
      );
    }
    if (entry()?.section === "local") {
      return (
        <>
          <View class="min-w-0 flex-1">
            <Text testID={id(`${item.id}-label`)} class={`text-foreground ${LABEL}`}>{branch()}</Text>
            {divergenceLabel() ? <Text testID={id(`${item.id}-divergence`)} class={`text-muted-foreground ${CAPTION}`}>{divergenceLabel()}</Text> : null}
          </View>
          {currentBadge(branch(), item.id)}
        </>
      );
    }
    return <Text testID={id(`${item.id}-label`)} class={`text-foreground ${LABEL}`}>{branch()}</Text>;
  };

  return () => mobile() ? (
    <>
      {trigger(true)}
      <MobileOverlayPanel
        testID={id("panel")}
        open={open()}
        title={t("gitView.branch.currentBranchTooltip")}
        closeLabel={t("dialog.common.actions.close")}
        onClose={() => changeOpen(false)}
        subheader={<MobileSheetSearch testID={id("search")} value={search()} onChange={search.set} placeholder={searchLabel()} />}
        scrollContent={false}
      >
        <OverlayScroll
          class="shrink"
          renderTarget={bindings => (
            <Scroll {...bindings} keyboardShouldPersistTaps="handled" class="min-h-0 shrink" contentClass="pe-1.5">
              {props.switchBlockedNotice ? <BlockedNotice mobile testID={id("notice")} notice={props.switchBlockedNotice} /> : null}
              {recentLocal().length > 0 ? (
                <MobileSheetSection title={groups().recent}>
                  {recentLocal().map(branch => row("recent", branch))}
                </MobileSheetSection>
              ) : null}
              <MobileSheetSection title={groups().local}>
                {filteredLocal().map(branch => row("local", branch))}
              </MobileSheetSection>
              <MobileSheetSection title={groups().remote}>
                {filteredRemote().map(branch => row("remote", branch))}
              </MobileSheetSection>
            </Scroll>
          )}
        />
      </MobileOverlayPanel>
    </>
  ) : (
    <Tooltip
      disabled={props.disabled || open()}
      triggerClass="min-w-0 max-w-full self-start"
      testID={id("tooltip")}
      sideOffset={8}
      content={<Text>{t("gitView.branch.currentBranchTooltip")}</Text>}
    >
      <DropdownMenu
        testID={id("menu")}
        open={open()}
        onOpenChange={(next, reason) => {
          if (reason === "cancel" && createFocused() === "name") {
            if (!composing()) cancelCreate();
          } else changeOpen(next);
        }}
        align="start"
        contentClass="w-72 p-0"
        trigger={trigger(false)}
      >
        <View class="relative min-h-0 overflow-hidden rounded-xl" style={{ maxHeight: windowSize().height * 0.6 }}>
          <View class="min-h-0" onFocusIn={() => focusCommand.set(true)} onFocusOut={() => focusCommand.set(false)}>
            <Command
              ref={node => { command = node; }}
              testID={props.testID}
              items={entries()}
              query={search()}
              placeholder={searchLabel()}
              accessibilityLabel={searchLabel()}
              empty={t("gitView.branch.empty")}
              onQueryChange={search.set}
              onSelect={(key) => {
                if (!takesTooltipPress()) select(key);
              }}
              onHighlightChange={key => { highlighted = key; }}
              onCancel={() => changeOpen(false)}
              shouldFilter={false}
              autoFocus={!showCreate()}
              listClass={`flex-none max-h-[${listLimit()}px] pt-[${4 + (props.switchBlockedNotice || showCreate() ? pinnedHeight() : 0)}px]`}
              renderItem={renderEntry}
              itemClass={item => props.currentBranch !== null && item.id === `local-${props.currentBranch}` ? "bg-interactive-selection" : undefined}
            />
          </View>
          {props.switchBlockedNotice || showCreate() ? (
            <View class="absolute start-0 end-0 top-8" onLayout={event => pinnedHeight.set(event.bounds.size.height)}>
              {props.switchBlockedNotice ? <BlockedNotice testID={id("notice")} notice={props.switchBlockedNotice} /> : null}
              {showCreate() ? (
                <View class="mx-1 my-1 flex-row items-center gap-2 rounded-lg px-2 py-1.5">
                  <Input
                    {...focusControl("name")}
                    testID={id("new-name")}
                    role="textbox"
                    accessibilityLabel={newNameLabel()}
                    placeholder={newNameLabel()}
                    value={newBranchName()}
                    autoFocus={props.defaultCreateBranchName !== undefined}
                    autoCapitalize="none"
                    autoCorrect={false}
                    onChange={event => newBranchName.set(event.value)}
                    onCompositionChange={event => composing.set(event.composing)}
                    submitBehavior="submit"
                    onSubmit={() => { void createBranch(); }}
                    class={`min-w-0 flex-1 bg-transparent placeholder:text-muted-foreground ${META}`}
                  />
                  <TooltipPressable
                    {...focusControl("confirm")}
                    testID={id("confirm")}
                    role="button"
                    accessibilityLabel={confirmLabel()}
                    disabled={!sanitizedName() || creating()}
                    accessibilityState={{ disabled: !sanitizedName() || creating(), busy: creating() }}
                    onPress={() => { void createBranch(); }}
                    class="size-4 shrink-0 text-muted-foreground hover:text-foreground disabled:opacity-50"
                  >
                    {creating() ? <Icon name="loader-4" class="animate-spin" /> : <Icon name="add" />}
                  </TooltipPressable>
                  <TooltipPressable
                    {...focusControl("cancel")}
                    testID={id("cancel")}
                    role="button"
                    accessibilityLabel={cancelLabel()}
                    disabled={creating()}
                    accessibilityState={{ disabled: creating() }}
                    onPress={cancelCreate}
                    class="size-4 shrink-0 text-muted-foreground hover:text-foreground disabled:opacity-50"
                  >
                    <Icon name="close" />
                  </TooltipPressable>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </DropdownMenu>
    </Tooltip>
  );
}
