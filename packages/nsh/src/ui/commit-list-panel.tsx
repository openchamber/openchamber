import { computed, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import type { GitLogEntry } from "@/lib/api/types";
import { rankByQuery } from "@/lib/search/fuzzySearch";
import type { TimeFormatPreference } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { formatDateTimeForPreference } from "../lib/timeFormat";
import { Button } from "./button";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator, ContextMenuSub } from "./context-menu";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
} from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip, TooltipContent } from "./tooltip";
import type { CommitActionsController } from "./use-commit-actions";

export type NativeCommitActions = CommitActionsController;

export type CommitActionsDropdownProps = {
  entry: GitLogEntry;
  actions: NativeCommitActions;
  testID?: string;
};

export type CommitListPanelProps = {
  commits: readonly GitLogEntry[];
  selectedHash: string | null;
  loading: boolean;
  error: string | null;
  onSelectCommit: (commit: GitLogEntry) => void;
  onRefresh: () => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  actions: NativeCommitActions;
  branchDivider?: {
    firstBaseHash: string;
    branchName: string;
    baseName: string;
    direction: "up" | "down";
  } | null;
  focusSelected?: boolean;
  onFocused?: () => void;
  timeFormatPreference?: TimeFormatPreference;
  testID?: string;
};

const LABEL = "text-[13.5px] leading-[20px]";
const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";

const mutationItems = [
  { capability: "hasCheckout", action: "checkout", key: "gitView.history.actions.checkout" },
  { capability: "hasCreateBranch", action: "openCreateBranch", key: "gitView.history.actions.createBranch" },
  { capability: "hasCherryPick", action: "cherryPick", key: "gitView.history.actions.cherryPick" },
  { capability: "hasRevert", action: "revert", key: "gitView.history.actions.revert" },
] as const;

const resetItems = [
  { mode: "soft", key: "gitView.history.actions.resetSoft" },
  { mode: "mixed", key: "gitView.history.actions.resetMixed" },
  { mode: "hard", key: "gitView.history.actions.resetHard" },
] as const;

function partID(id: string | undefined, part: string) {
  return id === undefined ? undefined : `${id}-${part}`;
}

function parseRefs(refs?: string) {
  return (refs ?? "").split(",").map((ref) => ref.trim()).filter(Boolean).map((ref) => {
    if (ref.startsWith("HEAD -> ")) return { name: ref.slice("HEAD -> ".length).trim(), head: true };
    if (ref.startsWith("tag: ")) return { name: ref.slice("tag: ".length).trim(), head: false };
    return { name: ref, head: ref === "HEAD" };
  });
}

function CommitMenuItems(props: CommitActionsDropdownProps & { contextual?: boolean }) {
  const Item = props.contextual ? ContextMenuItem : DropdownMenuItem;
  const Separator = props.contextual ? ContextMenuSeparator : DropdownMenuSeparator;
  const Sub = props.contextual ? ContextMenuSub : DropdownMenuSub;
  const id = (part: string) => partID(props.testID, part);
  const disabled = () => props.actions.busyHash !== null;
  const mutations = computed(() => mutationItems.filter(({ capability }) => props.actions[capability]));

  return (
    <>
      <Item
        testID={id("copy")}
        accessibilityLabel={t("gitView.history.copySha")}
        onSelect={() => props.actions.copySha(props.entry)}
      >
        <Icon name="file-copy" class={props.contextual ? "me-2 size-4 text-muted-foreground" : "size-4 text-muted-foreground"} />
        <Text>{t("gitView.history.copySha")}</Text>
      </Item>
      {props.actions.canMutate && mutations().length > 0 ? (
        <>
          <Separator />
          {mutations().map(({ action, key }) => (
            <Item
              testID={id(action)}
              label={t(key)}
              accessibilityLabel={t(key)}
              disabled={disabled()}
              onSelect={() => props.actions[action](props.entry)}
            />
          ))}
        </>
      ) : null}
      {props.actions.canMutate && props.actions.hasReset ? (
        <>
          <Separator />
          <Sub testID={id("reset")} label={t("gitView.history.actions.reset")} disabled={disabled()}>
            {resetItems.map(({ mode, key }) => (
              <Item
                testID={id(`reset-${mode}`)}
                label={t(key)}
                accessibilityLabel={t(key)}
                disabled={disabled()}
                class={mode === "hard" ? "text-status-error" : undefined}
                onSelect={() => props.actions.reset(props.entry, mode)}
              />
            ))}
          </Sub>
        </>
      ) : null}
    </>
  );
}

export function CommitActionsDropdown(props: CommitActionsDropdownProps) {
  const label = () => t("diffView.actions.moreActions");
  return (
    <Tooltip
      testID={partID(props.testID, "tooltip")}
      triggerClass="size-7 shrink-0"
      side="bottom"
      sideOffset={6}
      content={<Text>{label()}</Text>}
    >
      <DropdownMenu
        align="end"
        contentClass="min-w-44"
        trigger={
          <Button
            testID={props.testID}
            variant="ghost"
            size="sm"
            class="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
            accessibilityLabel={label()}
          >
            <Icon name="more-fill" class="size-4" />
          </Button>
        }
      >
        <CommitMenuItems entry={props.entry} actions={props.actions} testID={props.testID} />
      </DropdownMenu>
    </Tooltip>
  );
}

function BranchDivider(props: {
  divider: NonNullable<CommitListPanelProps["branchDivider"]>;
  count: number;
  testID?: string;
}) {
  return (
    <Tooltip
      triggerTestID={props.testID}
      testID={partID(props.testID, "tooltip")}
      triggerClass={`flex-row items-center gap-2 px-2 py-1.5 ${MICRO} text-muted-foreground`}
      side="bottom"
      sideOffset={4}
      class="max-w-72"
      content={
        <Text>
          {t(props.count === 1 ? "commitComparison.branchDividerSingle" : "commitComparison.branchDividerPlural", {
            count: props.count,
            branch: props.divider.branchName,
            base: props.divider.baseName,
          })}
        </Text>
      }
    >
      <Icon name={props.divider.direction === "down" ? "arrow-down-s" : "arrow-up"} class="size-3.5 shrink-0" />
      <Text class="truncate font-mono">{props.divider.branchName}</Text>
      <View class="h-px flex-1 bg-oc-edge-muted" />
    </Tooltip>
  );
}

function CommitRow(props: {
  entry: GitLogEntry;
  selected: boolean;
  focusSelected?: boolean;
  onFocused?: () => void;
  onPress: () => void;
  actions: NativeCommitActions;
  timeFormatPreference?: TimeFormatPreference;
  testID?: string;
}) {
  const row = signal<ViewRef | null>(null);
  const menuOpen = signal(false);
  const focused = signal(false);
  const id = (part: string) => partID(props.testID, part);
  const refs = computed(() => parseRefs(props.entry.refs));
  const metadata = computed(() => {
    const raw = props.entry.date;
    const date = new Date(raw);
    const formatted = Number.isNaN(date.getTime()) ? raw : formatDateTimeForPreference(date, props.timeFormatPreference ?? "auto", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    return `${props.entry.author_name} · ${formatted}`;
  });
  const hash = () => `· ${props.entry.hash.slice(0, 7)}`;
  effect(() => {
    if (focused()) return keymap.bind("shift+f10", () => menuOpen.set(true), { forFocus: true });
  });
  effect(() => {
    const node = row();
    if (node && props.selected && props.focusSelected) {
      node.focus();
      untracked(() => props.onFocused?.());
    }
  });
  return (
    <ContextMenu
      open={menuOpen()}
      onOpenChange={menuOpen.set}
      popupClass="min-w-44"
      triggerClass="w-full"
      trigger={
        <View
          ref={row.set}
          testID={props.testID}
          role="button"
          accessibilityLabel={[...refs().map(({ name }) => name), props.entry.message, metadata(), hash()].join(" ")}
          onPress={props.onPress}
          onFocus={() => focused.set(true)}
          onBlur={() => focused.set(false)}
          onKeyDown={({ key, repeat }) => {
            if (!repeat && key === "ContextMenu") menuOpen.set(true);
          }}
          class={`w-full min-w-0 flex-col gap-0.5 rounded-md px-2.5 py-2 text-start transition-colors focus-visible:bg-linear-to-b focus-visible:from-interactive-hover focus-visible:to-interactive-hover ${
            props.selected
              ? "bg-interactive-selection/45 text-foreground"
              : "text-foreground/85 hover:bg-interactive-hover/60 hover:text-foreground"
          }`}
        >
          {refs().length > 0 ? (
            <View class="flex-row flex-wrap items-center gap-1 pb-0.5">
              {refs().map(({ name, head }, index) => (
                <Text
                  testID={id(`ref-${index}`)}
                  class={`max-w-full truncate rounded px-1.5 py-0.5 font-mono text-[11px] leading-[11px] ${
                    head ? "bg-status-info-background text-status-info" : "bg-tile-inset text-muted-foreground"
                  }`}
                >
                  {name}
                </Text>
              ))}
            </View>
          ) : null}
          <Text
            testID={id("message")}
            class={`truncate ${LABEL} ${props.selected ? "font-semibold text-foreground" : "font-medium"}`}
            style={{ writingDirection: "auto" }}
            tooltip={<TooltipContent delay={600}><Text>{props.entry.message}</Text></TooltipContent>}
          >
            {props.entry.message}
          </Text>
          <View class={`min-w-0 flex-row items-center gap-1 ${MICRO} text-muted-foreground`}>
            <Text testID={id("metadata")} class="min-w-0 truncate">{metadata()}</Text>
            <Text testID={id("sha")} class="shrink-0 font-mono">{hash()}</Text>
          </View>
        </View>
      }
    >
      <CommitMenuItems contextual entry={props.entry} actions={props.actions} testID={props.testID} />
    </ContextMenu>
  );
}

export function CommitListPanel(props: CommitListPanelProps) {
  const search = signal("");
  const id = (part: string) => partID(props.testID, part);
  const searching = computed(() => Boolean(search().trim()));
  const filtered = computed(() =>
    searching() ? rankByQuery(props.commits, search(), (commit) => [commit.message, commit.author_name, commit.hash]) : props.commits,
  );
  const dividerIndex = computed(() =>
    !searching() && props.branchDivider ? filtered().findIndex((commit) => commit.hash === props.branchDivider?.firstBaseHash) : -1,
  );

  return () => {
    if (props.loading && props.commits.length === 0) {
      return (
        <View testID={props.testID} class="h-full flex-row items-center justify-center gap-2 px-4 text-muted-foreground">
          <Icon name="loader-4" class="size-4 animate-spin" />
          <Text class={LABEL}>{t("diffView.state.loadingChanges")}</Text>
        </View>
      );
    }
    if (props.error && props.commits.length === 0) {
      return (
        <View testID={props.testID} class="h-full flex-col items-center justify-center gap-2 px-4 text-center">
          <Text testID={id("error-title")} class={`${LABEL} font-semibold text-foreground`}>{t("commitComparison.loadError")}</Text>
          <Text testID={id("error-detail")} class={`${META} text-muted-foreground`}>{props.error}</Text>
          <Button testID={id("retry")} variant="outline" size="sm" onPress={props.onRefresh} label={t("diffView.actions.retry")} />
        </View>
      );
    }
    return (
      <View testID={props.testID} class="h-full min-h-0 flex-col">
        <View class="shrink-0 px-2.5 pt-2 pb-1.5">
          <View class="relative justify-center">
            <Input
              testID={id("search")}
              size="compact"
              value={search()}
              onChange={search.set}
              placeholder={t("commitComparison.search")}
              label={t("commitComparison.search")}
              class="ps-8 pe-7"
              inputClass="text-[13.5px]"
            />
            <Icon name="search" class="pointer-events-none absolute start-2.5 size-3.5 text-muted-foreground" />
            {search() ? (
              <View
                testID={id("clear")}
                role="button"
                onPress={() => search.set("")}
                accessibilityLabel={t("gitView.history.actions.cancelButton")}
                class="absolute end-1.5 size-5 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
              >
                <Icon name="close" class="size-3.5" />
              </View>
            ) : null}
          </View>
        </View>
        {filtered().length === 0 ? (
          <View testID={id("empty")} class={`flex-1 items-center justify-center px-4 text-center ${META} text-muted-foreground`}>
            <Text>{t("commitComparison.noCommits")}</Text>
          </View>
        ) : (
          <ScrollableOverlay outerClass="flex-1 min-h-0" class="px-1.5 pb-3" disableHorizontal>
            <View role="list" class="flex-col gap-0.5">
              <Each of={filtered()} key={(entry) => entry.hash}>
                {(entry, index) => (
                  <>
                    {props.branchDivider && dividerIndex() > 0 && index() === dividerIndex() ? (
                      <BranchDivider divider={props.branchDivider} count={dividerIndex()} testID={id("divider")} />
                    ) : null}
                    <CommitRow
                      testID={id(`row-${entry().hash}`)}
                      entry={entry()}
                      selected={entry().hash === props.selectedHash}
                      focusSelected={props.focusSelected}
                      onFocused={props.onFocused}
                      onPress={() => props.onSelectCommit(entry())}
                      actions={props.actions}
                      timeFormatPreference={props.timeFormatPreference}
                    />
                  </>
                )}
              </Each>
            </View>
            {props.hasMore && props.onLoadMore && !searching() ? (
              <View class="items-center pt-2">
                <Button
                  testID={id("more")}
                  variant="ghost"
                  size="xs"
                  onPress={props.onLoadMore}
                  disabled={props.loading}
                  class="px-3 text-muted-foreground hover:text-foreground"
                  accessibilityLabel={t(props.loading ? "gitView.history.loadingMore" : "gitView.history.loadMore")}
                >
                  {props.loading ? (
                    <View class="flex-row items-center gap-1">
                      <Icon name="loader-4" class="size-3 animate-spin" />
                      <Text>{t("gitView.history.loadingMore")}</Text>
                    </View>
                  ) : <Text>{t("gitView.history.loadMore")}</Text>}
                </Button>
              </View>
            ) : null}
          </ScrollableOverlay>
        )}
      </View>
    );
  };
}
