import { effect, keymap, platform, signal, Text, untracked, View } from "nsh";
import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import type { TodoSendExecution } from "@/components/session/todoSendExecution";
import { listModelVariantIds } from "@/lib/modelVariants";
import type { ModelVariantSource } from "@/lib/modelVariants";
import { selectConfigAgentsForDirectory, selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { cx } from "./class-names";
import { waitingBlink } from "./clock";
import { AgentSelector } from "./commands-agent-selector";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./dialog/dialog";
import { ModelSelector } from "./model-selector";
import { Skeleton } from "./skeleton";
import { ThinkingPill } from "./thinking-pill";

type TodoSendTarget = "session" | "worktree";

export type TodoSendEffortRequest = {
  providerID: string;
  modelID: string;
  variants: string[];
  agentName: string;
  configuredVariant: string | undefined;
};

export type TodoSendDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: TodoSendTarget;
  projectDirectory: string | null;
  submitting?: boolean;
  allowRunAsGoal?: boolean;
  onConfirm: (execution: TodoSendExecution) => Promise<void> | void;
  vscode?: boolean;
  loadAgentsStoreAgents?: () => void;
  resolveEffortForModelSelection?: (request: TodoSendEffortRequest) => string | undefined;
  testID?: string;
};

const META_LABEL = "text-[12.5px] leading-[18px] font-medium text-muted-foreground";

function ModelFieldSkeleton(props: { testID?: string }) {
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const blink = waitingBlink(() => true);
  const phone = platform.idiom === "phone";
  return (
    <View role="progressbar" accessibilityLabel={t("common.loading")} testID={props.testID}>
      <Skeleton class={cx(isMobile() || phone ? "h-8 w-full" : "h-7 w-48", "max-w-[320px] rounded-md", blink() && "opacity-40")} />
    </View>
  );
}

const EMPTY_EXECUTION: TodoSendExecution = {
  providerID: "",
  modelID: "",
  variant: "",
  agent: "",
  picked: { model: false, variant: false, agent: false },
};

type VariantModel = { id: string; variants?: ModelVariantSource };

export function TodoSendDialog(props: TodoSendDialogProps) {
  const execution = signal<TodoSendExecution>(EMPTY_EXECUTION);
  const defaultsResolved = signal(false);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const submitting = () => props.submitting === true;
  const showRunAsGoal = () => props.allowRunAsGoal === true && props.vscode !== true;
  const pickerDirectory = () => props.projectDirectory ?? undefined;
  const providers = select(useConfigStore, (state) => selectProvidersForDirectory(state, props.projectDirectory));
  const agents = select(useConfigStore, (state) => selectConfigAgentsForDirectory(state, props.projectDirectory ?? undefined));

  const modelOf = (providerID: string, modelID: string): VariantModel | undefined => {
    const provider = providers().find((item) => item.id === providerID);
    return provider?.models?.find((item: VariantModel) => item.id === modelID);
  };

  const resolveVariantForModel = (providerID: string, modelID: string, agentName: string) => {
    const configuredVariant = snapshot(useConfigStore).getDefaultVariantForModel(providerID, modelID, props.projectDirectory) ?? undefined;
    const variants = listModelVariantIds(modelOf(providerID, modelID)?.variants);
    const resolved = props.resolveEffortForModelSelection?.({ providerID, modelID, variants, agentName, configuredVariant });
    return resolved ?? "";
  };

  effect(() => {
    if (!props.open) return;
    const directory = props.projectDirectory;
    untracked(() => {
      const store = snapshot(useConfigStore);
      void store.loadProviders({ directory, source: "todoSendDialog" });
      void store.loadAgents({ directory });
      props.loadAgentsStoreAgents?.();
    });
  });

  effect(() => {
    if (!props.open) return;
    const directory = props.projectDirectory;
    execution.set(EMPTY_EXECUTION);
    defaultsResolved.set(false);
    if (!directory) {
      defaultsResolved.set(true);
      return;
    }
    let cancelled = false;
    void untracked(() => snapshot(useConfigStore).resolveDirectoryDefaultSelection(directory)).then(
      (defaults) => {
        if (cancelled) return;
        defaultsResolved.set(true);
        if (!defaults) return;
        const previous = untracked(execution);
        const next = { ...previous, providerID: defaults.providerId, modelID: defaults.modelId, variant: defaults.variant ?? "" };
        if (!previous.picked.agent) next.agent = defaults.agentName ?? "";
        execution.set(next);
      },
      () => {
        if (!cancelled) defaultsResolved.set(true);
      },
    );
    return () => {
      cancelled = true;
    };
  });

  effect(() => {
    if (!props.open || !defaultsResolved() || providers().length === 0 || execution().providerID) return;
    const provider = providers()[0];
    const nextModelID = provider?.models?.[0]?.id ?? "";
    untracked(() => {
      const previous = execution();
      execution.set({
        ...previous,
        providerID: provider?.id ?? "",
        modelID: nextModelID,
        variant: resolveVariantForModel(provider?.id ?? "", nextModelID, previous.agent),
      });
    });
  });

  const selectedModel = () => modelOf(execution().providerID, execution().modelID);
  const variantOptions = () => listModelVariantIds(selectedModel()?.variants);
  const hasVariantOptions = () => variantOptions().length > 0;

  effect(() => {
    if (!selectedModel() || hasVariantOptions() || !execution().variant) return;
    untracked(() => execution.set({ ...execution(), variant: "" }));
  });

  const canConfirm = () => defaultsResolved() && execution().providerID.trim().length > 0 && execution().modelID.trim().length > 0;

  const handleSubmit = () => {
    if (!untracked(canConfirm) || submitting()) return;
    void props.onConfirm(untracked(execution));
  };

  effect(() => {
    if (!props.open) return;
    return keymap.bind("mod+enter", handleSubmit, { when: "always" });
  });

  const update = (change: (previous: TodoSendExecution) => TodoSendExecution) => execution.set(change(untracked(execution)));

  const title = () =>
    props.target === "worktree"
      ? t("rightSidebar.contextNotesTodo.sendDialog.title.newWorktree")
      : t("rightSidebar.contextNotesTodo.sendDialog.title.newSession");

  return (
    <Dialog
      open={props.open}
      onOpenChange={(nextOpen) => {
        if (!submitting()) props.onOpenChange(nextOpen);
      }}
    >
      <DialogContent testID={props.testID} class="max-w-md overflow-visible">
        <DialogHeader>
          <DialogTitle>{title()}</DialogTitle>
        </DialogHeader>

        <View class="gap-4">
          <View class="min-w-0 gap-1.5">
            <Text class={META_LABEL}>{t("chat.modelControls.model")}</Text>
            {!defaultsResolved() ? (
              <ModelFieldSkeleton testID={part("model-loading")} />
            ) : (
              <ModelSelector
                providerId={execution().providerID}
                modelId={execution().modelID}
                directory={pickerDirectory()}
                class="max-w-[320px] justify-between"
                dropdownPortalToBody
                onChange={(providerID: string, modelID: string) =>
                  update((previous) => ({
                    ...previous,
                    providerID,
                    modelID,
                    variant: resolveVariantForModel(providerID, modelID, previous.agent),
                    picked: { ...previous.picked, model: true },
                  }))
                }
              />
            )}
          </View>
          <View class="gap-1.5">
            <Text class={META_LABEL}>{t("sessions.scheduledTasks.editor.thinkingLevel.label")}</Text>
            <ThinkingPill
              value={execution().variant}
              options={variantOptions()}
              disabled={!hasVariantOptions()}
              onChange={(variant: string) => update((previous) => ({ ...previous, variant, picked: { ...previous.picked, variant: true } }))}
            />
          </View>
          <View class="gap-1.5">
            <Text class={META_LABEL}>{t("sessions.scheduledTasks.editor.agent.label")}</Text>
            <AgentSelector
              agentName={execution().agent}
              directory={pickerDirectory()}
              filter={(agent: { mode?: string }) => isPrimaryMode(agent.mode)}
              dropdownPortalToBody
              onChange={(agent: string) => update((previous) => ({ ...previous, agent, picked: { ...previous.picked, agent: true } }))}
            />
          </View>
        </View>

        <View class={cx("flex-row items-center gap-3", showRunAsGoal() ? "justify-between" : "justify-end")}>
          {showRunAsGoal() ? (
            <View class="min-w-0 flex-row items-center gap-2">
              <Checkbox
                testID={part("goal")}
                checked={execution().runAsGoal === true}
                onChange={(runAsGoal) => update((previous) => ({ ...previous, runAsGoal }))}
                disabled={submitting()}
                ariaLabel={t("sessions.scheduledTasks.editor.goal.aria")}
              />
              <View
                testID={part("goal-label")}
                role="button"
                disabled={submitting()}
                onPress={() => update((previous) => ({ ...previous, runAsGoal: previous.runAsGoal !== true }))}
                class="text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                <Text class="truncate text-[13.5px] leading-[20px]">{t("sessions.scheduledTasks.editor.goal.label")}</Text>
              </View>
            </View>
          ) : null}
          <View class="flex-row items-center justify-end gap-2">
            <Button
              testID={part("cancel")}
              variant="ghost"
              size="sm"
              label={t("rightSidebar.contextNotesTodo.sendDialog.actions.cancel")}
              onPress={() => props.onOpenChange(false)}
              disabled={submitting()}
            />
            <Button
              testID={part("send")}
              size="sm"
              label={
                submitting()
                  ? t("rightSidebar.contextNotesTodo.sendDialog.actions.sending")
                  : t("rightSidebar.contextNotesTodo.sendDialog.actions.send")
              }
              onPress={handleSubmit}
              disabled={!canConfirm() || submitting()}
            />
          </View>
        </View>
      </DialogContent>
    </Dialog>
  );
}
