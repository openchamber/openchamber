import { computed, effect, signal, untracked, View } from "nsh";

import type { Session } from "@/lib/opencode/model";
import type { ProviderWithModelList } from "@/stores/config/types";
import { useUIStore } from "@/stores/useUIStore";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { ModelMultiSelect } from "./model-multi-select";
import type { ModelSelectionWithId } from "./model-multi-select";
import { toast } from "./toast";

export type AskOtherModelsDialogProps = {
  session: Session;
  turnUserMessageId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isCurrent?: () => boolean;
  firstPrompt?: { messageId: string } | { error: unknown } | null;
  askOtherModels?: (input: {
    session: Session;
    turnUserMessageId: string;
    models: ReadonlyArray<ModelSelectionWithId>;
  }) => Promise<{ runKey: string; failedCount: number }>;
  initialModels?: readonly ModelSelectionWithId[];
  isStarting?: boolean;
  modelPickerProviders?: ProviderWithModelList[];
  testID?: string;
};

export function AskOtherModelsDialog(props: AskOtherModelsDialogProps) {
  const models = signal<ModelSelectionWithId[]>([...(props.initialModels ?? [])]);
  const launchPending = signal(false);
  const starting = () => launchPending() || props.isStarting === true;
  const spaceTarget = computed(() => ({ requestId: null, directory: props.session.directory ?? null }));
  const turnKey = computed(() => JSON.stringify([props.session.id, props.session.directory, props.turnUserMessageId]));

  effect(() => {
    if (!props.open) return;
    turnKey();
    models.set(untracked(() => [...(props.initialModels ?? [])]));
  });

  const statusKey = computed(() => {
    const prompt = props.firstPrompt;
    if (prompt === undefined) return "multirun.ask.checking";
    if (prompt && "error" in prompt) return "multirun.ask.failed";
    return prompt?.messageId === props.turnUserMessageId ? "multirun.ask.description" : "multirun.ask.notFirstTurn";
  });
  const eligible = () => statusKey() === "multirun.ask.description";
  const disabled = () => !eligible() || models().length === 0 || starting();
  const startLabel = () => starting()
    ? t("multirun.fusion.actions.starting")
    : models().length === 1
      ? t("multirun.ask.startSingle", { count: models().length })
      : t("multirun.ask.startPlural", { count: models().length });
  const close = () => props.onOpenChange(false);

  const start = async () => {
    if (!props.open || disabled() || props.isCurrent?.() === false) return;
    const { session, turnUserMessageId, askOtherModels, onOpenChange, isCurrent } = props;
    launchPending.set(true);
    try {
      if (!askOtherModels) {
        toast.error(t("multirun.ask.failed"));
        return;
      }
      const result = await askOtherModels({ session, turnUserMessageId, models: models() });
      if (isCurrent?.() === false) return;
      if (result.failedCount > 0) {
        toast.error(t("multirun.launcher.toast.partialFailure", { failed: result.failedCount }));
      }
      onOpenChange(false);
      useUIStore.getState().setRunOverviewKey(result.runKey);
    } catch (error) {
      if (isCurrent?.() === false) return;
      toast.error(t(error instanceof Error && error.name === "NotFirstTurnError"
        ? "multirun.ask.notFirstTurn"
        : "multirun.ask.failed"));
    } finally {
      launchPending.set(false);
    }
  };

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        testID={id("popup")}
        backdropTestID={id("backdrop")}
        class="max-w-lg overflow-visible"
        clipsPopups={false}
        layerStyle={{ direction: direction() }}
        showCloseButton={false}
      >
        <DialogHeader testID={id("header")}>
          <DialogTitle testID={id("title")}>{t("multirun.ask.title")}</DialogTitle>
          <DialogDescription testID={id("description")}>{t(statusKey())}</DialogDescription>
        </DialogHeader>
        {eligible() ? (
          <ModelMultiSelect
            testID={id("picker")}
            providers={props.modelPickerProviders}
            selectedModels={models()}
            onAdd={(model: ModelSelectionWithId) => models.update((current) => [...current, model])}
            onRemove={(index: number) => models.update((current) => current.filter((_, i) => i !== index))}
            onUpdate={(index: number, model: ModelSelectionWithId) => models.update((current) => current.map((entry, i) => i === index ? model : entry))}
            dropdownSide="bottom"
            spaceTarget={spaceTarget()}
          />
        ) : null}
        <DialogFooter testID={id("footer")}>
          <Button testID={id("cancel")} variant="ghost" onPress={close} label={t("multirun.overview.cancel")} />
          <Button testID={id("start")} onPress={() => void start()} disabled={disabled()} label={startLabel()} />
        </DialogFooter>
        <View
          testID={id("close")}
          role="button"
          accessibilityLabel={t("dialog.common.actions.close")}
          onPress={close}
          class="absolute top-2.5 end-2.5 z-10 size-7 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
        >
          <Icon name="close" class="size-4" />
        </View>
      </DialogContent>
    </Dialog>
  );
}
