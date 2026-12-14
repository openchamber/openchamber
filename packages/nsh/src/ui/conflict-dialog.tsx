import { cleanup, computed, Image, platform, resource, Scroll, Text, View } from "nsh";

import type { MergeConflictDetails } from "@/lib/gitApi";
import type { loadMagicPrompts } from "@/lib/magicPrompts";
import type { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { direction, locale, t } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { icons } from "./icons";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

type InputState = ReturnType<typeof useInputStore.getState>;

export type ConflictDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conflictFiles?: string[];
  directory: string;
  operation: "merge" | "rebase";
  onAbort: () => void;
  onClearState?: () => void;
  onNavigatedToChat?: () => void;
  getConflictDetails?: (directory: string, signal: AbortSignal) => Promise<MergeConflictDetails>;
  loadMagicPrompts?: typeof loadMagicPrompts;
  setPendingInputText?: InputState["setPendingInputText"];
  setPendingSyntheticParts?: InputState["setPendingSyntheticParts"];
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const EMPTY_FILES: string[] = [];

export function ConflictDialog(props: ConflictDialogProps) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const currentSessionId = () => useSessionUIStore((state) => state.currentSessionId);
  const request = computed(() => {
    const { open, directory, getConflictDetails } = props;
    return open && directory && getConflictDetails ? { directory, getConflictDetails, locale: locale() } : null;
  });
  const result = resource(request, async (source, { signal }) => {
    try {
      return { source, details: await source.getConflictDetails(source.directory, signal), error: null };
    } catch (error) {
      return { source, details: null, error: error instanceof Error ? error.message : t("gitView.conflict.loadFailed") };
    }
  });
  const settled = () => {
    const value = result();
    return value?.source === request() ? value : undefined;
  };
  const isLoading = () => request() !== null && !settled();
  const details = () => settled()?.details;
  const files = () => details()?.unmergedFiles ?? props.conflictFiles ?? EMPTY_FILES;
  const operationLabel = () => t(props.operation === "merge" ? "gitView.operation.merge" : "gitView.operation.rebase");
  const newLabel = () => t("gitView.conflict.resolveNewSession");
  const currentLabel = () => t("gitView.conflict.resolveCurrentSession");
  const canWriteCurrentInput = () => Boolean(props.setPendingInputText && props.setPendingSyntheticParts);
  const close = () => props.onOpenChange(false);
  const continueLater = () => {
    props.onClearState?.();
    close();
  };

  let resolving: ReturnType<typeof request> = null;
  let disposed = false;
  cleanup(() => { disposed = true; });

  const resolve = async (target: "new" | "current") => {
    const source = request();
    if (!source || resolving === source || isLoading()) return;
    const conflict = details();
    if (!conflict) {
      toast.error(t("gitView.conflict.noDetailsAvailable"));
      return;
    }
    const sessionId = useSessionUIStore.getState().currentSessionId;
    if (target === "current" && !sessionId) {
      toast.error(t("gitView.conflict.noActiveSession"), { description: t("gitView.conflict.noActiveSessionDescription") });
      return;
    }
    if (target === "current" && !canWriteCurrentInput()) return;
    const { directory, operation, loadMagicPrompts } = props;
    const stillCurrent = () => !disposed && props.open && request() === source && props.operation === operation
      && (target === "new" || (useSessionUIStore.getState().currentSessionId === sessionId && canWriteCurrentInput()));
    resolving = source;
    try {
      if (!loadMagicPrompts) {
        toast.error(t("magicPrompts.toast.loadFailed"));
        return;
      }
      const prompts = await loadMagicPrompts(directory);
      if (!stillCurrent()) return;
      const initialPrompt = prompts.render("git.conflict.resolve.visible", {
        operation_label: operation,
        head_ref: conflict.headInfo || (operation === "merge" ? "MERGE_HEAD" : "REBASE_HEAD"),
      });
      const instructions = prompts.render("git.conflict.resolve.instructions", {
        operation_label: operation,
        directory,
        operation,
        head_info: conflict.headInfo || "N/A",
        continue_cmd: operation === "merge" ? "git commit --no-edit" : "git rebase --continue",
      });
      const payload = `${operation} conflict context (JSON)\n${JSON.stringify({
        directory,
        operation: conflict.operation,
        headInfo: conflict.headInfo,
        statusPorcelain: conflict.statusPorcelain,
        unmergedFiles: conflict.unmergedFiles,
        diff: conflict.diff,
      }, null, 2)}`;
      const syntheticParts = [
        { text: instructions, synthetic: true },
        { text: payload, synthetic: true },
      ];
      if (target === "new") {
        useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: directory, initialPrompt, syntheticParts });
      } else {
        props.setPendingInputText?.(initialPrompt, "replace");
        props.setPendingSyntheticParts?.(syntheticParts);
      }
      continueLater();
      props.onNavigatedToChat?.();
    } catch (error) {
      if (stillCurrent()) {
        toast.error(t("magicPrompts.toast.loadFailed"), { description: error instanceof Error ? error.message : undefined });
      }
    } finally {
      if (resolving === source) resolving = null;
    }
  };

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class="max-w-md"
        sheet={platform.idiom === "phone"}
        layerStyle={{ direction: direction() }}
      >
        <Scroll class="min-h-0 shrink" contentClass="gap-4" scrollbar={false}>
          <DialogHeader>
            <View class="flex-row items-center gap-2">
              <Image src={icons.alert} accessibilityElementsHidden class="tint-current size-5 shrink-0 text-status-warning" />
              <DialogTitle testID={id("title")}>{t("gitView.conflict.detectedTitle", { operation: operationLabel() })}</DialogTitle>
            </View>
            <DialogDescription testID={id("description")}>
              {t("gitView.conflict.detectedDescription", { operation: props.operation })}
            </DialogDescription>
          </DialogHeader>

          {isLoading() && (
            <View testID={id("loading")} class="flex-row items-center justify-center gap-2 py-4 text-muted-foreground">
              <Image src={icons["loader-4"]} accessibilityElementsHidden class="tint-current size-4 animate-spin" />
              <Text class={META}>{t("gitView.conflict.loading")}</Text>
            </View>
          )}

          {settled()?.error && (
            <View testID={id("error")} class="rounded-lg p-3">
              <Text class={`${META} text-status-error break-words`}>
                {t("gitView.conflict.errorLoadingDetails", { message: settled()?.error ?? "" })}
              </Text>
            </View>
          )}

          {files().length > 0 && (
            <View class="gap-2 overflow-hidden">
              <View class="flex-row items-center justify-between">
                <Text testID={id("files-label")} class={`${META} text-muted-foreground`}>{t("gitView.conflict.conflictedFiles")}</Text>
                <View testID={id("count")} class="rounded bg-surface-elevated px-1.5 py-0.5">
                  <Text class={`${MICRO} text-muted-foreground`}>
                    {formatNumberToLocaleString(files().length, "en", { useGrouping: false })}
                  </Text>
                </View>
              </View>
              <ScrollableOverlay frameTestID={id("files")} outerClass="max-h-40 rounded-lg bg-surface-elevated" class="max-h-40" contentClass="p-3" disableHorizontal fillContainer={false}>
                <View role="list" class="gap-1">
                  <Each of={files()} key="index">
                    {(file, index) => (
                      <View testID={id(`file-${index()}`)} tooltip={<TooltipContent><Text>{file()}</Text></TooltipContent>}>
                        <Text class={`${MICRO} text-surface-elevated-foreground font-mono truncate`}>{file()}</Text>
                      </View>
                    )}
                  </Each>
                </View>
              </ScrollableOverlay>
            </View>
          )}

          {details()?.headInfo && (
            <View class="gap-1 overflow-hidden">
              <Text testID={id("head-label")} class={`${META} text-muted-foreground`}>{t("gitView.conflict.headInfo")}</Text>
              <ScrollableOverlay frameTestID={id("head")} outerClass="max-h-24 rounded-lg bg-surface-elevated" class="max-h-24" contentClass="p-3" disableHorizontal fillContainer={false}>
                <Text class={`${MICRO} text-surface-elevated-foreground font-mono break-words whitespace-pre-wrap`}>{details()?.headInfo}</Text>
              </ScrollableOverlay>
            </View>
          )}

          <View class="gap-2 pt-2">
            <Button testID={id("new")} variant="default" onPress={() => void resolve("new")} disabled={isLoading() || !details()} class="w-full gap-2" accessibilityLabel={newLabel()}>
              <Icon name={isLoading() ? "loader-4" : "add"} accessibilityElementsHidden class={isLoading() ? "tint-current size-4 animate-spin" : "tint-current size-4"} />
              <Text>{newLabel()}</Text>
            </Button>
            <Button testID={id("current")} variant="outline" onPress={() => void resolve("current")} disabled={isLoading() || !details() || !currentSessionId() || !canWriteCurrentInput()} class="w-full gap-2" accessibilityLabel={currentLabel()}>
              <Icon name={isLoading() ? "loader-4" : "chat-1"} accessibilityElementsHidden class={isLoading() ? "tint-current size-4 animate-spin" : "tint-current size-4"} />
              <Text>{currentLabel()}</Text>
            </Button>
            <View class="flex-row gap-2 pt-1">
              <Button testID={id("later")} variant="ghost" size="sm" onPress={continueLater} class="flex-1" label={t("gitView.conflict.continueLater")} />
              <Button testID={id("abort")} variant="destructive" size="sm" onPress={() => { props.onAbort(); close(); }} class="flex-1" label={t("gitView.conflict.abortOperation", { operation: operationLabel() })} />
            </View>
          </View>
        </Scroll>
      </DialogContent>
    </Dialog>
  );
}
