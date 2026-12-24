import { batch, cleanup, computed, effect, platform, signal, Text, View, windowSize } from "nsh";
import { AlertDialog } from "nsh/base";

import type { GitStashHashActions } from "@/lib/api/gitStash";
import type { GitAPI, GitStashEntry } from "@/lib/api/types";
import { rankByQuery } from "@/lib/search/fuzzySearch";

import { direction, locale, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { longPressTooltip } from "./row-tooltip";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { TOOLTIP_DELAY, Tooltip, TooltipContent } from "./tooltip";

export type StashesGit = Pick<GitAPI,
  "listGitStashes" | "countGitStashFiles" | "stashGitChanges" | "applyGitStash" | "popGitStash" | "dropGitStash"
>;

export type StashesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  directory: string | null;
  hasUncommittedChanges: boolean;
  hasStagedChanges?: boolean;
  uncommittedFileCount: number;
  onChanged?: (change?: { affectsIndex?: boolean }) => void | Promise<void>;
  git?: StashesGit;
  testID?: string;
};

const STASH_COMMIT_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const LONG_PRESS_DELAY = 600;

const ACTIONS = {
  apply: { method: "applyGitStash", icon: "inbox-unarchive", success: "gitView.stashes.toast.applySuccess", failed: "gitView.stashes.toast.applyFailed" },
  pop: { method: "popGitStash", icon: "inbox-unarchive-fill", success: "gitView.stashes.toast.popSuccess", failed: "gitView.stashes.toast.popFailed" },
  drop: { method: "dropGitStash", icon: "delete-bin", success: "gitView.stashes.toast.dropSuccess", failed: "gitView.stashes.toast.dropFailed" },
} as const;
const ACTION_KINDS = ["apply", "pop", "drop"] as const;
type StashAction = typeof ACTION_KINDS[number];
type Operation = "create" | `${StashAction}:${string}`;

async function confirmDrop(stash: GitStashEntry): Promise<boolean> {
  const result = await AlertDialog.show({
    title: t("gitView.stashes.confirm.drop", { name: stash.message || t("gitView.stashes.untitled") }),
    actions: [
      { id: "cancel", label: t("dialog.common.actions.cancel"), role: "cancel" },
      { id: "drop", label: t("gitView.stashes.actions.drop"), role: "destructive" },
    ],
    closeOnEscape: true,
  });
  return result.action === "drop";
}

export function StashesDialog(props: StashesDialogProps) {
  const stashes = signal<GitStashEntry[]>([]);
  const hashActions = signal<GitStashHashActions>({ available: true });
  const fileCounts = signal<Record<string, number>>({});
  const loading = signal(false);
  const query = signal("");
  const message = signal("");
  const operation = signal<Operation | null>(null);
  let loadVersion = 0;
  let active = true;
  let confirming = false;
  let listedDirectory: string | null = null;
  let listedGit: StashesGit | undefined;

  cleanup(() => { active = false; });

  const load = async (directory: string, git: StashesGit) => {
    const version = ++loadVersion;
    const current = () => active && version === loadVersion && props.directory === directory && props.git === git;
    loading.set(true);
    try {
      const { stashes: entries, hashActions: allowed } = await git.listGitStashes(directory);
      if (current()) {
        batch(() => {
          fileCounts.set({});
          stashes.set(entries);
          hashActions.set(allowed ?? { available: true });
        });
      }
    } catch (error) {
      if (current()) toast.error(error instanceof Error ? error.message : t("gitView.stashes.toast.loadFailed"));
    } finally {
      if (current()) loading.set(false);
    }
  };

  effect(() => {
    const directory = props.directory;
    const git = props.git;
    const open = props.open;
    locale();
    if (listedDirectory !== directory || listedGit !== git) {
      listedDirectory = directory;
      listedGit = git;
      batch(() => {
        stashes.set([]);
        hashActions.set({ available: true });
        fileCounts.set({});
        loading.set(false);
      });
    }
    if (open && directory && git) void load(directory, git);
    return () => { loadVersion += 1; };
  });

  effect(() => {
    const directory = props.directory;
    const git = props.git;
    const entries = stashes();
    if (!props.open || !directory || !git || entries.length === 0) return;
    let cancelled = false;
    void git.countGitStashFiles(directory, entries.map((stash) => stash.ref)).then(({ counts }) => {
      if (!cancelled) fileCounts.set(counts);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  });

  const filtered = computed(() => rankByQuery(stashes(), query(), (stash) => [stash.message, stash.ref, stash.relativeTime]));
  const ready = () => Boolean(props.directory && props.git) && operation() === null;
  const offers = (stash: GitStashEntry, kind: StashAction) => STASH_COMMIT_HASH.test(stash.hash) && (kind === "apply" || hashActions().available);
  const unavailable = () => {
    const actions = hashActions();
    if (actions.available || stashes().length === 0) return null;
    if (actions.reason === "multiple-stashes") return t("gitView.stashes.hashActions.multipleStashes");
    return actions.reason === "git-too-old"
      ? t("gitView.stashes.hashActions.gitTooOld", { version: actions.version ?? "" })
      : t("gitView.stashes.hashActions.gitVersionUnknown");
  };
  const canCreate = () => ready() && props.hasUncommittedChanges;
  const refresh = async (directory: string, git: StashesGit, affectsIndex: boolean) => {
    if (active && props.open && props.directory === directory && props.git === git) await load(directory, git);
    if (active && props.directory === directory && props.git === git) await props.onChanged?.({ affectsIndex });
  };

  const create = async () => {
    const { directory, git, hasStagedChanges } = props;
    if (!directory || !git || !canCreate() || confirming) return;
    operation.set("create");
    try {
      const { created } = await git.stashGitChanges(directory, { message: message().trim() || undefined });
      if (!active) return;
      if (created) {
        toast.success(t("gitView.stashes.toast.created"));
        message.set("");
      } else {
        toast.info(t("gitView.stashes.toast.noChanges"));
      }
      await refresh(directory, git, Boolean(created && hasStagedChanges));
    } catch (error) {
      if (active) toast.error(error instanceof Error ? error.message : t("gitView.stashes.toast.createFailed"));
    } finally {
      if (active) operation.set(null);
    }
  };

  const act = async (stash: GitStashEntry, kind: StashAction) => {
    const { directory, git } = props;
    if (!directory || !git || !ready() || confirming || !offers(stash, kind)) return;
    const action = ACTIONS[kind];
    const reportError = (message?: string) => {
      if (active) toast.error(message ?? t(action.failed));
    };
    if (kind === "drop") {
      confirming = true;
      try {
        if (!await confirmDrop(stash)) return;
      } catch (error) {
        reportError(error instanceof Error ? error.message : undefined);
        return;
      } finally {
        confirming = false;
      }
      if (!active || !props.open || directory !== props.directory || git !== props.git) return;
    }
    operation.set(`${kind}:${stash.ref}`);
    try {
      await git[action.method](directory, { ref: stash.hash });
      if (active) toast.success(t(action.success));
    } catch (error) {
      reportError(error instanceof Error ? error.message : undefined);
    } finally {
      try {
        await refresh(directory, git, kind !== "drop");
      } catch (error) {
        reportError(error instanceof Error ? error.message : undefined);
      } finally {
        if (active) operation.set(null);
      }
    }
  };

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const createLabel = () => t("gitView.stashes.actions.stashCurrentWithCount", { count: props.uncommittedFileCount });
  const messageDisabled = () => operation() !== null || !props.hasUncommittedChanges;
  const sheet = platform.idiom === "phone";
  const maxHeight = () => Math.floor(windowSize().height * 0.7);
  const emptyLabel = () => query() ? t("gitView.stashes.empty.search") : t("gitView.stashes.empty.list");

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        testID={props.testID}
        sheet={sheet}
        layerStyle={{ direction: direction() }}
        class={`max-w-[672px] max-h-[${maxHeight()}px]`}
      >
        <DialogHeader>
          <View testID={id("title")} class="flex-row items-center gap-2">
            <Icon name="archive-stack" class="size-4 text-muted-foreground" />
            <DialogTitle>{t("gitView.stashes.title")}</DialogTitle>
          </View>
          <DialogDescription testID={id("description")}>{t("gitView.stashes.description")}</DialogDescription>
        </DialogHeader>
        <View class="shrink-0 gap-1.5">
          <View class="gap-2 sm:flex-row">
            <Input
              testID={id("message")}
              value={message()}
              onChange={message.set}
              placeholder={t("gitView.stashes.messagePlaceholder")}
              disabled={messageDisabled()}
              autoFocus={props.open && props.hasUncommittedChanges}
              class="sm:w-auto sm:flex-1"
            />
            <Button testID={id("create")} accessibilityLabel={createLabel()} disabled={!canCreate()} onPress={() => void create()} class="px-2.5">
              <Icon
                name={operation() === "create" ? "loader-4" : "inbox-archive"}
                class={operation() === "create" ? "size-4 animate-spin" : "size-4"}
                testID={operation() === "create" ? id("create-busy") : undefined}
              />
              <Text>{createLabel()}</Text>
            </Button>
          </View>
          <Text testID={id("hint")} class="text-[12px] leading-[17px] text-muted-foreground">
            {t("gitView.stashes.includeUntrackedHint")}
          </Text>
        </View>
        <View class="-mx-5 shrink-0 border-t border-oc-edge" />
        <View class="relative shrink-0">
          <Input
            testID={id("search")}
            value={query()}
            onChange={query.set}
            placeholder={t("gitView.stashes.searchPlaceholder")}
            autoFocus={props.open && !props.hasUncommittedChanges}
            class="ps-8"
          />
          <View class="pointer-events-none absolute start-2.5 inset-y-0 justify-center">
            <Icon name="search" class="size-3.5 text-muted-foreground" />
          </View>
        </View>
        {unavailable() ? <Text testID={id("hash-actions")} class="shrink-0 text-[12px] leading-[17px] text-muted-foreground">{unavailable() ?? ""}</Text> : null}
        <ScrollableOverlay frameTestID={id("list")} fillContainer={false} outerClass="shrink" class="shrink" disableHorizontal>
          {loading() ? (
            <View testID={id("loading")} class="items-center justify-center py-10 text-muted-foreground">
              <Icon name="loader-4" class="size-5 animate-spin" />
            </View>
          ) : filtered().length === 0 ? (
            <Text testID={id(query() ? "no-results" : "empty")} class="py-8 text-center text-[16px] leading-[24px] text-muted-foreground">
              {emptyLabel()}
            </Text>
          ) : filtered().map((stash, index) => {
            const rowId = (part?: string) => id(`row-${stash.ref}${part ? `-${part}` : ""}`);
            const countLabel = () => {
              const count: number | undefined = fileCounts()[stash.ref];
              return count === undefined ? t("gitView.stashes.fileCountLoading") : t("gitView.stashes.fileCount", { count });
            };
            const position = index === 0 && !query().trim()
              ? t("gitView.stashes.latestLabel")
              : t("gitView.stashes.itemNumber", { number: index + 1 });
            return (
              <View testID={rowId()} class="group -mx-2 flex-row items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-interactive-hover">
                <View class="min-w-0 flex-1">
                  <Text
                    testID={rowId("name")}
                    class="truncate text-[13.5px] leading-[20px] text-foreground"
                    style={{ writingDirection: stash.message ? "auto" : undefined, textAlign: direction() === "rtl" ? "right" : "left" }}
                  >
                    {stash.message || t("gitView.stashes.untitled")}
                  </Text>
                  <Tooltip delay={TOOLTIP_DELAY} sideOffset={6} testID={rowId("ref-tooltip")} content={<Text>{stash.ref}</Text>}>
                    <Text class="truncate text-[12px] leading-[17px] text-muted-foreground" testID={rowId("details")}>
                      {`${position} · ${stash.relativeTime} · ${countLabel()}`}
                    </Text>
                  </Tooltip>
                </View>
                <View class="flex-row shrink-0 items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
                  {ACTION_KINDS.map((kind) => (
                    <StashActionButton
                      kind={kind}
                      testID={rowId(kind)}
                      busy={operation() === `${kind}:${stash.ref}`}
                      disabled={!ready() || !offers(stash, kind)}
                      hint={kind === "apply" ? undefined : unavailable() ?? undefined}
                      onPress={() => void act(stash, kind)}
                    />
                  ))}
                </View>
              </View>
            );
          })}
        </ScrollableOverlay>
      </DialogContent>
    </Dialog>
  );
}

function StashActionButton(props: { kind: StashAction; testID?: string; busy: boolean; disabled: boolean; hint?: string; onPress: () => void }) {
  const touch = platform.idiom === "phone" || platform.idiom === "pad";
  const longPress = touch ? longPressTooltip() : undefined;
  const label = () => t(`gitView.stashes.actions.${props.kind}`);
  const color = () => props.kind === "drop" ? "text-status-error" : "text-muted-foreground hover:text-foreground";
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      accessibilityHint={props.hint}
      accessibilityState={{ busy: props.busy, disabled: props.disabled }}
      disabled={props.disabled}
      delayLongPress={LONG_PRESS_DELAY}
      onLongPress={longPress?.onLongPress}
      onPress={props.onPress}
      class={`size-6 items-center justify-center rounded-md transition-colors hover:bg-interactive-hover disabled:opacity-50 ${color()}`}
      tooltip={
        <TooltipContent sideOffset={6} delay={TOOLTIP_DELAY} open={longPress?.open()} testID={props.testID ? `${props.testID}-tooltip` : undefined}>
          <Text>{label()}</Text>
        </TooltipContent>
      }
    >
      <Icon
        name={props.busy ? "loader-4" : ACTIONS[props.kind].icon}
        class={`size-3.5 ${props.busy ? "animate-spin" : ""}`}
        testID={props.busy && props.testID ? `${props.testID}-busy` : undefined}
      />
    </View>
  );
}
