import { batch, cleanup, computed, effect, resource, Scroll, signal, Text, View } from "nsh";

import { mergePlanText } from "@/lib/account/planMerge";
import type { PlanSide } from "@/lib/account/planMerge";
import type { AccountStorageBackend, PlanConflict, StorageRequestError } from "@/lib/account/storage";

import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { dialogSheetSurface } from "./dialog/sheet-surface";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { rem } from "./root-size";
import { toast } from "./toast";

type ConflictChunk = Extract<PlanConflict["chunks"][number], { type: "conflict" }>;
type ConflictView = { state: "loading" } | { state: "gone" } | { state: "ready"; conflict: PlanConflict };

export type PlanConflictDialogProps = {
  backend: AccountStorageBackend;
  target: { key: string; title: string } | null;
  onClose: () => void;
  view?: ConflictView;
  storageRequestError?: typeof StorageRequestError;
  containerWidth?: number;
  sheet?: boolean;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";
const LOADING: ConflictView = { state: "loading" };

function Version(props: {
  label: string;
  lines: string[];
  chosen: boolean;
  sideBySide: boolean;
  onChoose: () => void;
  testID?: string;
}) {
  const text = () => props.lines.length > 0 ? props.lines.join("") : t("settings.account.storage.conflict.removed");
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={`${props.label} ${text()}`.trim().replace(/\s+/g, " ")}
      accessibilityState={{ pressed: props.chosen }}
      onPress={props.onChoose}
      class={`min-w-0 rounded-[7px] border p-2 text-start transition-colors ${props.sideBySide ? "flex-1" : ""} ${
        props.chosen ? "border-primary-base bg-interactive-selection" : "border-interactive-border hover:bg-interactive-hover"
      } ${FOCUS_FILL}`}
    >
      <View class="min-h-6 justify-center">
        <Text class={META}>{props.label}</Text>
      </View>
      <Scroll testID={props.testID ? `${props.testID}-preview` : undefined} class="mt-1 max-h-40">
        <Text class="whitespace-pre-wrap break-words font-mono text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground">{text()}</Text>
      </Scroll>
    </View>
  );
}

export function PlanConflictDialog(props: PlanConflictDialogProps) {
  const request = computed(() => {
    const key = props.target?.key;
    return key && props.view === undefined ? { key, backend: props.backend } : null;
  }, { equals: (a, b) => a?.key === b?.key && a?.backend === b?.backend });
  const loaded = resource(request, async ({ key, backend }): Promise<ConflictView> => {
    try {
      return { state: "ready", conflict: await backend.planConflict(key) };
    } catch {
      return { state: "gone" };
    }
  });
  const view = () => {
    const value = props.view ?? (!request() || loaded.loading() ? LOADING : loaded() ?? LOADING);
    return value.state === "ready" && value.conflict.key !== props.target?.key ? LOADING : value;
  };
  const choices = signal<(PlanSide | undefined)[]>([]);
  const step = signal(0);
  const saving = signal(false);
  let revision = 0;
  const reset = () => batch(() => {
    revision += 1;
    choices.set([]);
    step.set(0);
    saving.set(false);
  });
  const targetKey = computed(() => props.target?.key);
  effect(() => {
    targetKey();
    void props.backend;
    reset();
  });
  cleanup(() => { revision += 1; });
  const conflicts = computed(() => {
    const value = view();
    return value.state === "ready" ? value.conflict.chunks.filter((chunk): chunk is ConflictChunk => chunk.type === "conflict") : [];
  });
  const current = () => conflicts()[step()];
  const merged = computed(() => {
    const value = view();
    return value.state === "ready" ? mergePlanText(value.conflict.chunks, choices()) : null;
  });
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const sheet = () => props.sheet ?? dialogSheetSurface();
  const sideBySide = () => (props.containerWidth ?? 0) >= rem(28);
  const maxWidth = () => Math.min(672, (props.containerWidth ?? 704) - (sheet() ? 0 : 32));
  const title = () => t("settings.account.storage.conflict.title", { title: props.target?.title ?? "" });
  const description = () => t("settings.account.storage.conflict.description");

  const close = () => {
    batch(() => {
      reset();
      props.onClose();
    });
  };
  const choose = (side: PlanSide) => {
    const index = step();
    batch(() => {
      choices.update((previous) => {
        const next = [...previous];
        next[index] = side;
        return next;
      });
      if (index < conflicts().length - 1) step.set(index + 1);
    });
  };
  const resolve = async () => {
    const value = view();
    const text = merged();
    const key = targetKey();
    const backend = props.backend;
    if (saving() || value.state !== "ready" || text === null || !key || value.conflict.key !== key) return;
    const submitted = revision;
    const stillCurrent = () => submitted === revision && targetKey() === key && props.backend === backend;
    saving.set(true);
    try {
      await backend.resolvePlan(key, value.conflict.token, value.conflict.local, text);
      if (!stillCurrent()) return;
      toast.success(t("settings.account.storage.conflict.resolved"));
      close();
    } catch (error) {
      if (!stillCurrent()) return;
      const ErrorClass = props.storageRequestError;
      const changed = ErrorClass
        ? error instanceof ErrorClass && error.code !== "failed"
        : error instanceof Error && error.name === "StorageRequestError" && "code" in error && error.code !== "failed";
      toast.error(t(changed
        ? "settings.account.storage.conflict.changed"
        : "settings.account.storage.conflict.failed"));
    } finally {
      if (stillCurrent()) saving.set(false);
    }
  };

  return (
    <Dialog open={props.target !== null} onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent
        testID={props.testID}
        backdropTestID={partID("backdrop")}
        sheet={sheet()}
        showCloseButton={false}
        layerStyle={{ direction: direction() }}
        class={`max-w-[${Math.max(0, maxWidth())}px]`}
        ownPadding
        accessibilityLabel={title()}
        accessibilityDescription={description()}
      >
        <Scroll class="min-h-0 shrink" contentClass={`relative gap-4 ${sheet() ? "p-4" : "p-5"}`}>
          <DialogHeader>
            <DialogTitle testID={partID("title")}>{title()}</DialogTitle>
            <DialogDescription testID={partID("description")}>{description()}</DialogDescription>
          </DialogHeader>
          {view().state === "loading" ? <Text testID={partID("loading")} class={META}>{t("settings.account.storage.checking")}</Text> : null}
          {view().state === "gone" ? <Text testID={partID("gone")} class={META}>{t("settings.account.storage.conflict.gone")}</Text> : null}
          {current() ? (
            <View class="gap-2">
              <Text testID={partID("part")} class={META}>
                {t("settings.account.storage.conflict.part", { index: step() + 1, count: conflicts().length })}
              </Text>
              <View class={`gap-2 ${sideBySide() ? "flex-row" : "flex-col"}`}>
                <Version
                  testID={partID("local")}
                  label={t("settings.account.storage.conflict.thisMachine")}
                  lines={current()?.local ?? []}
                  chosen={choices()[step()] === "local"}
                  sideBySide={sideBySide()}
                  onChoose={() => choose("local")}
                />
                <Version
                  testID={partID("remote")}
                  label={t("settings.account.storage.conflict.otherMachine")}
                  lines={current()?.remote ?? []}
                  chosen={choices()[step()] === "remote"}
                  sideBySide={sideBySide()}
                  onChoose={() => choose("remote")}
                />
              </View>
              <View class="flex-row flex-wrap items-center gap-2">
                <Button testID={partID("both")} size="xs" class={FOCUS_FILL} variant={choices()[step()] === "both" ? "default" : "outline"}
                  onPress={() => choose("both")} label={t("settings.account.storage.conflict.both")} />
                {conflicts().length > 1 ? (
                  <>
                    <Button testID={partID("previous")} size="xs" variant="ghost" class={FOCUS_FILL} disabled={step() === 0}
                      onPress={() => step.update((index) => Math.max(0, index - 1))}
                      label={t("settings.account.storage.conflict.previous")} />
                    <Button testID={partID("next")} size="xs" variant="ghost" class={FOCUS_FILL} disabled={step() >= conflicts().length - 1}
                      onPress={() => step.update((index) => Math.min(conflicts().length - 1, index + 1))}
                      label={t("settings.account.storage.conflict.next")} />
                  </>
                ) : null}
              </View>
            </View>
          ) : null}
          <DialogFooter>
            <Button testID={partID("cancel")} size="sm" variant="outline" class={FOCUS_FILL}
              onPress={close} label={t("dialog.common.actions.cancel")} />
            <Button testID={partID("resolve")} size="sm" class={FOCUS_FILL} disabled={saving() || merged() === null}
              onPress={() => void resolve()} label={t("settings.account.storage.conflict.resolve")} />
          </DialogFooter>
          <View testID={partID("close")} role="button" accessibilityLabel={t("dialog.common.actions.close")} onPress={close}
            class={`absolute top-2.5 end-2.5 z-10 size-7 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-[7px] text-muted-foreground hover:text-foreground transition-colors ${FOCUS_FILL}`}>
            <Icon name="close" class="size-4" />
          </View>
        </Scroll>
      </DialogContent>
    </Dialog>
  );
}
