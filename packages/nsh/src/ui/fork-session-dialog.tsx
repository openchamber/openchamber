import { computed, effect, keymap, signal, Text, untracked, View } from "nsh";

import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import { EXECUTION_FORK_DEFAULT_INSTRUCTIONS, EXECUTION_FORK_GOAL_INSTRUCTIONS } from "@/lib/messages/executionMeta";
import { listModelVariantIds } from "@/lib/modelVariants";
import { selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { AgentSelector } from "./commands-agent-selector";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./dialog/dialog";
import { ModelSelector } from "./model-selector";
import { Textarea } from "./textarea";
import { ThinkingPill } from "./thinking-pill";

export type ForkSessionExecution = {
  providerID: string;
  modelID: string;
  variant: string;
  agent: string;
  instructions: string;
  createWorktree?: boolean;
  runAsGoal?: boolean;
};

export type ForkSessionSpaceOffer = {
  allows: (providerId: string) => boolean;
  usable: { providerId: string; modelId: string } | null;
};

export type ForkSessionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectDirectory: string | null;
  sourceSessionId: string | null;
  worktreeProjectDirectory: string | null;
  submitting?: boolean;
  onConfirm: (execution: ForkSessionExecution) => Promise<void> | void;
  catalogDirectory?: string | null;
  canCreateWorktree?: boolean;
  isVSCodeRuntime?: boolean;
  spaceOffer?: ForkSessionSpaceOffer | null;
  onLoadAgents?: () => void;
  onEnsureGitStatus?: () => void;
  testID?: string;
};

const LABEL = "text-[12.5px] leading-[18px] font-medium text-muted-foreground";
const TOGGLE_LABEL = "truncate text-[13.5px] leading-[20px] text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50";

export function ForkSessionDialog(props: ForkSessionDialogProps) {
  const providers = select(useConfigStore, (state) => selectProvidersForDirectory(state, props.catalogDirectory ?? undefined));
  const providerID = signal(untracked(() => snapshot(useConfigStore).currentProviderId));
  const modelID = signal(untracked(() => snapshot(useConfigStore).currentModelId));
  const variant = signal(untracked(() => snapshot(useConfigStore).currentVariant || ""));
  const agent = signal(untracked(() => snapshot(useConfigStore).currentAgentName || ""));
  const instructions = signal(EXECUTION_FORK_DEFAULT_INSTRUCTIONS);
  const createWorktree = signal(false);
  const runAsGoal = signal(false);
  const submitting = () => props.submitting ?? false;
  const showCreateWorktree = () => !(props.isVSCodeRuntime ?? false) && (props.canCreateWorktree ?? false);
  const showRunAsGoal = () => !(props.isVSCodeRuntime ?? false);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);

  const toggleRunAsGoal = (next: boolean) => {
    runAsGoal.set(next);
    const current = instructions();
    if (next && current === EXECUTION_FORK_DEFAULT_INSTRUCTIONS) instructions.set(EXECUTION_FORK_GOAL_INSTRUCTIONS);
    else if (!next && current === EXECUTION_FORK_GOAL_INSTRUCTIONS) instructions.set(EXECUTION_FORK_DEFAULT_INSTRUCTIONS);
  };

  effect(() => {
    if (!props.open) return;
    untracked(() => {
      const config = snapshot(useConfigStore);
      void config.loadProviders({ directory: props.projectDirectory, source: "forkSessionDialog" });
      void config.loadAgents({ directory: props.projectDirectory });
      props.onLoadAgents?.();
      props.onEnsureGitStatus?.();
      providerID.set(config.currentProviderId);
      modelID.set(config.currentModelId);
      variant.set(config.currentVariant || "");
      agent.set(config.currentAgentName || "");
      instructions.set(EXECUTION_FORK_DEFAULT_INSTRUCTIONS);
      createWorktree.set(false);
      runAsGoal.set(false);
    });
  });

  effect(() => {
    const list = providers();
    const offer = props.spaceOffer ?? null;
    const provider = providerID();
    const model = modelID();
    if (!props.open || list.length === 0) return;
    untracked(() => {
      if (offer && !offer.allows(provider)) {
        providerID.set(offer.usable?.providerId ?? "");
        modelID.set(offer.usable?.modelId ?? "");
        variant.set("");
        return;
      }
      if (provider && model) return;
      const chosen = list.find((item) => item.id === provider) ?? list[0];
      const models = Array.isArray(chosen?.models) ? chosen.models : [];
      const hasModel = models.some((item) => item.id === model);
      if (chosen?.id === provider && hasModel) return;
      providerID.set(chosen?.id ?? "");
      modelID.set(hasModel ? model : models[0]?.id ?? "");
      variant.set("");
    });
  });

  const variantOptions = computed(() => {
    const provider = providers().find((item) => item.id === providerID());
    const model = provider?.models?.find((item) => item.id === modelID());
    return listModelVariantIds(model?.variants ?? null);
  });
  const hasVariantOptions = () => variantOptions().length > 0;

  effect(() => {
    if (!hasVariantOptions() && variant()) variant.set("");
  });

  const canConfirm = () => providerID().trim().length > 0 && modelID().trim().length > 0 && instructions().trim().length > 0;

  const submit = () => {
    if (!canConfirm() || submitting()) return;
    void props.onConfirm({
      providerID: providerID(),
      modelID: modelID(),
      variant: variant(),
      agent: agent(),
      instructions: instructions(),
      createWorktree: showCreateWorktree() && createWorktree(),
      runAsGoal: showRunAsGoal() && runAsGoal(),
    });
  };

  effect(() => {
    if (!props.open) return;
    return keymap.bind({ "mod+enter": submit, "ctrl+enter": submit }, { when: "always" });
  });

  const agentFilter = (candidate: { mode?: string }) => isPrimaryMode(candidate.mode);

  return (
    <Dialog
      open={props.open}
      onOpenChange={(nextOpen) => {
        if (!submitting()) props.onOpenChange(nextOpen);
      }}
    >
      <DialogContent testID={props.testID} class="max-w-md overflow-visible" clipsPopups={false}>
        <DialogHeader>
          <DialogTitle>{t("chat.messageBody.actions.startNewSession")}</DialogTitle>
        </DialogHeader>

        <View class="flex-col gap-4">
          <View class="min-w-0 flex-col gap-1.5">
            <Text class={LABEL}>{t("chat.modelControls.model")}</Text>
            <ModelSelector
              providerId={providerID()}
              modelId={modelID()}
              class="max-w-[320px] justify-between"
              dropdownPortalToBody
              spaceDirectory={props.projectDirectory}
              onChange={(nextProviderID: string, nextModelID: string) => {
                providerID.set(nextProviderID);
                modelID.set(nextModelID);
                variant.set("");
              }}
            />
          </View>
          <View class="flex-col gap-1.5">
            <Text class={LABEL}>{t("sessions.scheduledTasks.editor.thinkingLevel.label")}</Text>
            <ThinkingPill value={variant()} options={variantOptions()} disabled={!hasVariantOptions()} onChange={(next: string) => variant.set(next)} />
          </View>
          <View class="flex-col gap-1.5">
            <Text class={LABEL}>{t("sessions.scheduledTasks.editor.agent.label")}</Text>
            <AgentSelector agentName={agent()} filter={agentFilter} dropdownPortalToBody onChange={(next: string) => agent.set(next)} />
          </View>
          <View class="flex-col gap-1.5">
            <Text class={LABEL}>{t("chat.messageBody.forkDialog.instructions.label")}</Text>
            <Textarea
              testID={part("instructions")}
              value={instructions()}
              onChange={(next) => instructions.set(next)}
              placeholder={t("chat.messageBody.forkDialog.instructions.placeholder")}
              accessibilityLabel={t("chat.messageBody.forkDialog.instructions.label")}
              hasError={instructions().trim().length === 0}
              disabled={submitting()}
            />
          </View>
        </View>

        <View class={`flex-row items-center gap-3 ${showCreateWorktree() || showRunAsGoal() ? "justify-between" : "justify-end"}`}>
          <View class="min-w-0 flex-row flex-wrap items-center gap-x-4 gap-y-1">
            {showCreateWorktree() ? (
              <View class="min-w-0 flex-row items-center gap-2">
                <Checkbox
                  testID={part("worktree")}
                  checked={createWorktree()}
                  onChange={(next) => createWorktree.set(next)}
                  disabled={submitting()}
                  ariaLabel={t("chat.messageBody.forkDialog.createWorktree")}
                />
                <View
                  testID={part("worktree-label")}
                  role="button"
                  focusable
                  accessibilityLabel={t("chat.messageBody.forkDialog.createWorktree")}
                  disabled={submitting()}
                  onPress={() => createWorktree.set(!createWorktree())}
                  class={TOGGLE_LABEL}
                >
                  <Text>{t("chat.messageBody.forkDialog.createWorktree")}</Text>
                </View>
              </View>
            ) : null}
            {showRunAsGoal() ? (
              <View class="min-w-0 flex-row items-center gap-2">
                <Checkbox
                  testID={part("goal")}
                  checked={runAsGoal()}
                  onChange={toggleRunAsGoal}
                  disabled={submitting()}
                  ariaLabel={t("sessions.scheduledTasks.editor.goal.aria")}
                />
                <View
                  testID={part("goal-label")}
                  role="button"
                  focusable
                  accessibilityLabel={t("sessions.scheduledTasks.editor.goal.label")}
                  disabled={submitting()}
                  onPress={() => toggleRunAsGoal(!runAsGoal())}
                  class={TOGGLE_LABEL}
                >
                  <Text>{t("sessions.scheduledTasks.editor.goal.label")}</Text>
                </View>
              </View>
            ) : null}
          </View>
          <View class="flex-row items-center justify-end gap-2">
            <Button
              testID={part("cancel")}
              variant="ghost"
              size="sm"
              disabled={submitting()}
              onPress={() => props.onOpenChange(false)}
              label={t("rightSidebar.contextNotesTodo.sendDialog.actions.cancel")}
            />
            <Button
              testID={part("send")}
              size="sm"
              disabled={!canConfirm() || submitting()}
              onPress={submit}
              label={submitting() ? t("rightSidebar.contextNotesTodo.sendDialog.actions.sending") : t("rightSidebar.contextNotesTodo.sendDialog.actions.send")}
            />
          </View>
        </View>
      </DialogContent>
    </Dialog>
  );
}
