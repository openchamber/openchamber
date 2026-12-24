import { effect, platform, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

import { captureRuntimeInstance } from "@/lib/runtime-switch";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { FieldEdges } from "./input/input";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";

export type DirtyBranchSwitchDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetBranch: string;
  changedFileCount: number;
  onCommitAndSwitch: (message: string, pushAfter: boolean) => Promise<void>;
  onGenerateMessage: () => Promise<string>;
  onRevertAndSwitch: () => Promise<void>;
  testID?: string;
};

type PendingAction = "generate" | "commit" | "revert";

export function DirtyBranchSwitchDialog(props: DirtyBranchSwitchDialogProps) {
  const commitMessage = signal("");
  const pushAfter = signal(false);
  const pendingAction = signal<PendingAction | null>(null);
  const isProcessing = () => pendingAction() !== null;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const placeholder = () => t("gitView.commit.messagePlaceholder");
  const pushLabel = () => t("gitView.dirtySwitch.pushAfterCommit");
  const revertLabel = () => t("gitView.dirtySwitch.revertAndSwitch");
  const commitLabel = () => t("gitView.dirtySwitch.commitAndSwitch");
  const sheet = platform.idiom === "phone";

  effect(() => {
    if (!props.open) {
      commitMessage.set("");
      pushAfter.set(false);
    }
  });

  const changeOpen = (open: boolean) => {
    if (!isProcessing()) props.onOpenChange(open);
  };

  const run = async (action: PendingAction, perform: (isCurrentRuntime: () => boolean) => Promise<void>) => {
    if (isProcessing()) return;
    pendingAction.set(action);
    const isCurrentRuntime = captureRuntimeInstance();
    try {
      await perform(isCurrentRuntime);
    } catch (error) {
      if (isCurrentRuntime()) toast.error(error instanceof Error ? error.message : t("gitView.dirtySwitch.actionFailed"));
    } finally {
      pendingAction.set(null);
    }
  };

  const generate = () => void run("generate", async (isCurrentRuntime) => {
    const generated = await props.onGenerateMessage();
    if (generated && isCurrentRuntime()) commitMessage.set(generated);
  });

  const commit = () => void run("commit", async (isCurrentRuntime) => {
    const { onGenerateMessage, onCommitAndSwitch } = props;
    const pushes = pushAfter();
    let message = commitMessage().trim();
    if (!message) {
      message = (await onGenerateMessage()).trim();
      if (!isCurrentRuntime()) return;
      if (!message) {
        toast.error(t("gitView.toast.enterCommitMessage"));
        return;
      }
      commitMessage.set(message);
    }
    await onCommitAndSwitch(message, pushes);
  });

  const revert = () => void run("revert", () => props.onRevertAndSwitch());
  const spinner = (action: PendingAction) => (
    <Icon name="loader-4" testID={id(`${action}-spinner`)} class="size-4 animate-spin" />
  );

  return (
    <Dialog open={props.open} onOpenChange={changeOpen}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class={sheet ? undefined : "max-w-md"}
        layerStyle={{ direction: direction() }}
        sheet={sheet}
        role="dialog"
        showCloseButton={false}
        closeOnEscape={!isProcessing()}
        closeOnBackdropPress={!isProcessing()}
      >
        <Scroll class="min-h-0 shrink" contentClass="gap-4">
          <DialogHeader testID={id("header")}>
            <View class="flex-row items-center gap-2">
              <Icon name="alert" class="size-5 text-status-warning" />
              <DialogTitle testID={id("title")} class="shrink">
                {t("gitView.dirtySwitch.title")}
              </DialogTitle>
            </View>
            <DialogDescription
              testID={id("description")}
              class={sheet ? "text-start" : "text-center sm:text-start"}
            >
              {props.changedFileCount === 1
                ? t("gitView.dirtySwitch.descriptionSingle", { branch: props.targetBranch })
                : t("gitView.dirtySwitch.descriptionPlural", { branch: props.targetBranch, count: props.changedFileCount })}
            </DialogDescription>
          </DialogHeader>

          <View
            testID={id("field")}
            class="group relative flex-row items-center gap-2 rounded-lg px-3 py-2 dark:bg-surface-background/50 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]"
          >
            <FieldEdges radius={8} />
            <Input
              testID={id("message")}
              role="textbox"
              accessibilityLabel={placeholder()}
              accessibilityState={{ disabled: isProcessing() }}
              value={commitMessage()}
              placeholder={placeholder()}
              autoFocus
              readonly={isProcessing()}
              disabled={isProcessing()}
              onChange={({ value }) => commitMessage.set(value)}
              onSubmit={commit}
              submitBehavior="submit"
              class={`min-w-0 flex-1 bg-transparent text-foreground placeholder:text-muted-foreground ${sheet ? "h-5 text-[14px] leading-5" : "h-[18px] text-[12.5px] leading-[18px]"}`}
            />
            <Tooltip
              testID={id("generate-tooltip")}
              triggerClass="shrink-0"
              sideOffset={8}
              content={<Text>{t("gitView.commit.generateAria")}</Text>}
            >
              <TooltipPressable
                testID={id("generate")}
                role="button"
                accessibilityLabel={t("gitView.commit.generate")}
                accessibilityState={{ disabled: isProcessing() }}
                disabled={isProcessing()}
                onPress={generate}
                class="size-4 shrink-0 text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                {pendingAction() === "generate"
                  ? spinner("generate")
                  : <Icon name="ai-generate-2" class="size-4 text-primary" />}
              </TooltipPressable>
            </Tooltip>
          </View>

          <View testID={id("push-row")} class="flex-row items-center gap-2">
            <Checkbox
              testID={id("push")}
              checked={pushAfter()}
              onChange={(checked) => { if (!isProcessing()) pushAfter.set(checked); }}
              disabled={isProcessing()}
              ariaLabel={pushLabel()}
            />
            <Text
              testID={id("push-label")}
              class={`shrink leading-5 text-foreground cursor-pointer select-none ${sheet ? "text-[14px]" : "text-[13.5px]"}`}
              onPress={() => { if (!isProcessing()) pushAfter.set(!pushAfter()); }}
            >
              {pushLabel()}
            </Text>
          </View>

          <View testID={id("actions")} class="flex-row items-center justify-between gap-2 pt-1">
            <Button
              testID={id("revert")}
              variant="destructive"
              size="sm"
              onPress={revert}
              disabled={isProcessing()}
              accessibilityLabel={revertLabel()}
              class="gap-2"
            >
              {pendingAction() === "revert" ? spinner("revert") : null}
              <Text>{revertLabel()}</Text>
            </Button>
            <Button
              testID={id("commit")}
              size="sm"
              onPress={commit}
              disabled={isProcessing()}
              accessibilityLabel={commitLabel()}
              class="gap-2"
            >
              {pendingAction() === "commit" ? spinner("commit") : null}
              <Text>{commitLabel()}</Text>
            </Button>
          </View>
        </Scroll>
        <View
          testID={id("close")}
          role="button"
          accessibilityLabel={t("dialog.common.actions.close")}
          onPress={() => changeOpen(false)}
          class="absolute top-2.5 end-2.5 z-10 size-7 items-center justify-center rounded-[7px] text-muted-foreground hover:text-foreground"
        >
          <Icon name="close" />
        </View>
      </DialogContent>
    </Dialog>
  );
}
