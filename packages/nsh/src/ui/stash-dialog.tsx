import type { JSX } from "nsh";
import { cleanup, createMotion, signal, Text, View, windowSize } from "nsh";

import { direction, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { toast } from "./toast";

export type StashDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  operation: "merge" | "rebase";
  targetBranch: string;
  onConfirm: (restoreAfter: boolean) => Promise<void>;
  defaultRestoreAfter?: boolean;
  processing?: boolean;
  availableWidth?: number;
  sheet?: boolean;
  testID?: string;
};

function ProcessingIcon() {
  const spin = createMotion({ enter: "spin" });
  cleanup(() => spin.stop());
  return (
    <View class="size-4 shrink-0" style={spin.style} accessibilityElementsHidden>
      <Icon name="loader-4" />
    </View>
  );
}

const META = "text-[12.5px] leading-[18px]";

function Step(props: { testID?: string; number: number; children: JSX.Element }) {
  return (
    <View testID={props.testID} class="flex-row">
      <Text class={`${META} shrink-0`}>{`${new NumberFormat("en").format(props.number)}. `}</Text>
      <Text class={`${META} shrink`}>{props.children}</Text>
    </View>
  );
}

export function StashDialog(props: StashDialogProps) {
  const restoreAfter = signal(props.defaultRestoreAfter ?? true);
  const confirming = signal(false);
  const processing = () => props.processing || confirming();
  const operationLabel = () => t(props.operation === "merge" ? "gitView.operation.merge" : "gitView.operation.rebase");
  const operationStep = () => `${operationLabel()} ${t(props.operation === "merge" ? "gitView.stash.mergeWith" : "gitView.stash.rebaseOnto")} `;
  const description = () => t("gitView.stash.description", { operation: props.operation });
  const confirmLabel = () => processing()
    ? t("gitView.common.processing")
    : t("gitView.stash.confirmButton", { operation: operationLabel() });
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const dismiss = () => {
    if (!processing()) props.onOpenChange(false);
  };
  const confirm = async () => {
    if (processing()) return;
    const { onConfirm, onOpenChange } = props;
    confirming.set(true);
    try {
      await onConfirm(restoreAfter());
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("gitView.toast.syncActionFailed", { action: operationLabel() }));
    } finally {
      confirming.set(false);
    }
  };

  return (
    <Dialog open={props.open} onOpenChange={dismiss}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class="max-w-md"
        sheet={props.sheet}
        layerStyle={{
          direction: direction(),
          paddingHorizontal: props.availableWidth === undefined
            ? undefined
            : Math.max(0, (windowSize().width - props.availableWidth) / 2) + 16,
        }}
        closeOnEscape={false}
        closeOnBackdropPress={false}
        onCancel={dismiss}
        accessibilityLabel={t("gitView.stash.title")}
        accessibilityDescription={description()}
      >
        <DialogHeader>
          <View class="flex-row items-center gap-2">
            <Icon name="alert" class="size-5 text-status-warning" />
            <DialogTitle testID={id("title")}>{t("gitView.stash.title")}</DialogTitle>
          </View>
          <DialogDescription testID={id("description")}>{description()}</DialogDescription>
        </DialogHeader>
        <View class="py-2">
          <Text testID={id("intro")} class={`${META} mb-3 text-muted-foreground`}>
            {t("gitView.stash.thisWill")}
          </Text>
          <View class="gap-1" role="list">
            <Step testID={id("step-1")} number={1}>{t("gitView.stash.stepStash")}</Step>
            <Step testID={id("step-2")} number={2}>
              {operationStep()}
              <Text class="font-mono text-primary">{props.targetBranch}</Text>
            </Step>
            {restoreAfter() ? (
              <Step testID={id("step-3")} number={3}>{t("gitView.stash.stepRestore")}</Step>
            ) : null}
          </View>
        </View>
        <View class="flex-row items-center gap-2 py-2">
          <Checkbox
            testID={id("restore")}
            checked={restoreAfter()}
            onChange={(checked) => restoreAfter.set(checked)}
            disabled={processing()}
            ariaLabel={t("gitView.stash.restoreAria")}
          />
          <Text
            testID={id("restore-label")}
            focusable={false}
            class="shrink text-[13.5px] leading-[20px] text-foreground cursor-pointer select-none"
            onPress={() => {
              if (!processing()) restoreAfter.set(!restoreAfter());
            }}
          >
            {t("gitView.stash.restoreAfterOperation", { operation: props.operation })}
          </Text>
        </View>
        <DialogFooter class="gap-2">
          <Button
            testID={id("cancel")}
            variant="ghost"
            size="sm"
            onPress={dismiss}
            disabled={processing()}
            label={t("gitView.common.cancel")}
          />
          <Button
            testID={id("confirm")}
            variant="default"
            size="sm"
            onPress={() => void confirm()}
            disabled={processing()}
            class={processing() ? "gap-1.5 px-2" : "gap-1.5"}
            accessibilityLabel={confirmLabel()}
          >
            {processing() ? <ProcessingIcon /> : null}
            <Text>{confirmLabel()}</Text>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
