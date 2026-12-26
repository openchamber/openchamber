import { effect, keymap, signal, Text, untracked, View } from "nsh";

import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import { listModelVariantIds } from "@/lib/modelVariants";
import { selectProvidersForDirectory, useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { memo, select } from "../state/bind";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { AgentSelector } from "./commands-agent-selector";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { ModelSelector } from "./model-selector";
import { ThinkingPill } from "./thinking-pill";

export type ReviewFlowExecution = {
  providerID: string;
  modelID: string;
  variant: string;
  agent: string;
  generateHandoff: boolean;
  autoReview: boolean;
};

export type SpaceModelOffer = {
  held: boolean;
  allows: (providerID: string) => boolean;
  fallbackModel: { providerId: string; modelId: string } | null;
};

export type ReviewFlowDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectDirectory: string | null;
  submitting?: boolean;
  onConfirm: (execution: ReviewFlowExecution) => Promise<void> | void;
  catalogDirectory?: string;
  loadAgentsStoreAgents?: () => void;
  autoReviewAvailable?: boolean;
  spaceModelOffer?: SpaceModelOffer | null;
  testID?: string;
};

const getInitialExecution = (params: { providerID: string; modelID: string; variant: string; agent: string }): ReviewFlowExecution => ({
  providerID: params.providerID,
  modelID: params.modelID,
  variant: params.variant,
  agent: params.agent,
  generateHandoff: true,
  autoReview: false,
});

const agentFilter = (agent: { mode?: string }) => isPrimaryMode(agent.mode);

export function ReviewFlowDialog(props: ReviewFlowDialogProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const submitting = () => props.submitting === true;
  const configCatalog = select(useConfigStore, ({ providers, directoryScoped, activeDirectoryKey }) => (
    { providers, directoryScoped, activeDirectoryKey }
  ), (a, b) => a.providers === b.providers && a.directoryScoped === b.directoryScoped && a.activeDirectoryKey === b.activeDirectoryKey);
  const providers = memo(() => selectProvidersForDirectory(configCatalog(), props.catalogDirectory));
  const loadProviders = select(useConfigStore, (state) => state.loadProviders);
  const loadAgents = select(useConfigStore, (state) => state.loadAgents);
  const current = select(useConfigStore, (state) => ({
    providerID: state.currentProviderId,
    modelID: state.currentModelId,
    variant: state.currentVariant || "",
    agent: state.currentAgentName || "",
  }), (a, b) => a.providerID === b.providerID && a.modelID === b.modelID && a.variant === b.variant && a.agent === b.agent);

  const execution = signal<ReviewFlowExecution>(getInitialExecution(untracked(current)));
  const providerId = memo(() => execution().providerID);
  const modelId = memo(() => execution().modelID);
  const variant = memo(() => execution().variant);
  const update = (change: Partial<ReviewFlowExecution>) => execution.set({ ...untracked(execution), ...change });

  effect(() => {
    if (!props.open) return;
    const directory = props.projectDirectory;
    const load = loadProviders();
    const loadConfigAgents = loadAgents();
    const loadAgentsStoreAgents = props.loadAgentsStoreAgents;
    untracked(() => {
      void load({ directory, source: "reviewFlowDialog" });
      void loadConfigAgents({ directory });
      loadAgentsStoreAgents?.();
    });
  });

  effect(() => {
    if (!props.open) return;
    const next = current();
    untracked(() => execution.set(getInitialExecution(next)));
  });

  effect(() => {
    if (!props.open) return;
    const list = providers();
    const offer = props.spaceModelOffer ?? null;
    const providerID = providerId();
    const modelID = modelId();
    if (list.length === 0) return;
    untracked(() => {
      if (offer?.held && !offer.allows(providerID)) {
        const usable = offer.fallbackModel;
        if (!usable && !providerID) return;
        update({ providerID: usable?.providerId ?? "", modelID: usable?.modelId ?? "", variant: "" });
        return;
      }
      if (providerID && modelID) return;
      const provider = list.find((item) => item.id === providerID) ?? list[0];
      const models = Array.isArray(provider?.models) ? provider.models : [];
      const hasModel = models.some((item) => item.id === modelID);
      if (provider?.id === providerID && hasModel) return;
      const nextProvider = provider?.id ?? "";
      const nextModel = hasModel ? modelID : models[0]?.id ?? "";
      if (nextProvider !== providerID || nextModel !== modelID || untracked(variant)) {
        update({ providerID: nextProvider, modelID: nextModel, variant: "" });
      }
    });
  });

  const variantOptions = memo(() => {
    const provider = providers().find((item) => item.id === providerId());
    return listModelVariantIds(provider?.models?.find((item) => item.id === modelId())?.variants);
  });
  const hasVariantOptions = () => variantOptions().length > 0;

  effect(() => {
    if (hasVariantOptions() || !variant()) return;
    untracked(() => update({ variant: "" }));
  });

  const canConfirm = () => providerId().trim().length > 0 && modelId().trim().length > 0;

  const handleSubmit = () => {
    if (!props.open || !canConfirm() || submitting()) return;
    void props.onConfirm(untracked(execution));
  };

  effect(() => {
    if (!props.open) return;
    const bindings = Object.fromEntries(
      ["ctrl", "cmd", "ctrl+cmd"].flatMap((modifier) =>
        ["", "+shift", "+alt", "+alt+shift"].map((extra) => [`${modifier}${extra}+enter`, handleSubmit] as const)),
    );
    return keymap.bind(bindings, { when: "always", overFocused: true, repeat: true });
  });

  const dismiss = () => { if (!submitting()) props.onOpenChange(false); };
  const toggle = (field: "generateHandoff" | "autoReview") => {
    if (!submitting()) update({ [field]: !untracked(execution)[field] });
  };

  return (
    <Dialog open={props.open} onOpenChange={(nextOpen) => { if (!submitting()) props.onOpenChange(nextOpen); }}>
      <DialogContent
        testID={props.testID}
        backdropTestID={id("backdrop")}
        class="max-w-md overflow-visible"
        clipsPopups={false}
        showCloseButton={false}
        closeOnEscape={!submitting()}
        closeOnBackdropPress={!submitting()}
      >
        <DialogHeader>
          <DialogTitle testID={id("title")}>{t("diffView.reviewDialog.title")}</DialogTitle>
          <DialogDescription testID={id("description")}>{t("diffView.reviewDialog.description")}</DialogDescription>
        </DialogHeader>

        <View class="gap-4">
          <View
            testID={id("info")}
            class="rounded-md border border-review-flow-info-border bg-review-flow-info px-3 py-2 text-[12.5px] leading-[18px] text-foreground"
          >
            <Text>{t("diffView.reviewDialog.info")}</Text>
          </View>

          <View testID={id("handoff")} onPress={() => toggle("generateHandoff")} focusable={false} class="flex-row items-center gap-2 text-[13.5px] leading-[20px] text-foreground">
            <Checkbox
              testID={id("handoff-box")}
              checked={execution().generateHandoff}
              onChange={(generateHandoff) => update({ generateHandoff })}
              disabled={submitting()}
              ariaLabel={t("diffView.reviewDialog.generateHandoff")}
              class="disabled:opacity-50 focus-visible:bg-interactive-hover focus-visible:ring-0 focus-visible:ring-offset-0"
            />
            <Text>{t("diffView.reviewDialog.generateHandoff")}</Text>
          </View>

          {() => (props.autoReviewAvailable !== false ? (
            <View testID={id("auto-review")} onPress={() => toggle("autoReview")} focusable={false} class="flex-row items-center gap-2 text-[13.5px] leading-[20px] text-foreground">
              <Checkbox
                testID={id("auto-review-box")}
                checked={execution().autoReview}
                onChange={(autoReview) => update({ autoReview })}
                disabled={submitting()}
                ariaLabel={t("diffView.reviewDialog.autoReview")}
                class="disabled:opacity-50 focus-visible:bg-interactive-hover focus-visible:ring-0 focus-visible:ring-offset-0"
              />
              <Text>{t("diffView.reviewDialog.autoReview")}</Text>
            </View>
          ) : null)}

          <View class="min-w-0 gap-1.5">
            <Text testID={id("model-label")} class="text-[12.5px] leading-[18px] font-medium text-muted-foreground">{t("chat.modelControls.model")}</Text>
            <ModelSelector
              testID={id("model")}
              providerId={providerId()}
              modelId={modelId()}
              class="max-w-[320px] justify-between"
              dropdownPortalToBody
              spaceDirectory={props.projectDirectory}
              onChange={(providerID: string, modelID: string) => update({ providerID, modelID, variant: "" })}
            />
          </View>

          <View class="gap-1.5">
            <Text testID={id("thinking-label")} class="text-[12.5px] leading-[18px] font-medium text-muted-foreground">{t("sessions.scheduledTasks.editor.thinkingLevel.label")}</Text>
            <ThinkingPill
              testID={id("thinking")}
              value={variant()}
              options={variantOptions()}
              disabled={!hasVariantOptions() || submitting()}
              onChange={(variant: string) => update({ variant })}
            />
          </View>

          <View class="gap-1.5">
            <Text testID={id("agent-label")} class="text-[12.5px] leading-[18px] font-medium text-muted-foreground">{t("sessions.scheduledTasks.editor.agent.label")}</Text>
            <AgentSelector
              testID={id("agent")}
              agentName={execution().agent}
              filter={agentFilter}
              dropdownPortalToBody
              onChange={(agent: string) => update({ agent })}
            />
          </View>
        </View>

        <DialogFooter>
          <Button
            testID={id("cancel")}
            variant="ghost"
            size="sm"
            disabled={submitting()}
            label={t("diffView.reviewDialog.actions.cancel")}
            class="focus-visible:bg-interactive-hover"
            onPress={dismiss}
          />
          <Button
            testID={id("start")}
            size="sm"
            disabled={!canConfirm() || submitting()}
            label={submitting() ? t("diffView.reviewDialog.actions.starting") : t("diffView.reviewDialog.actions.start")}
            class="focus-visible:bg-review-flow-start-focus"
            onPress={handleSubmit}
          />
        </DialogFooter>
        <View
          testID={id("close")}
          role="button"
          accessibilityLabel={t("dialog.common.actions.close")}
          class="absolute top-2.5 end-2.5 z-10 size-7 max-[1025px]:pointer-coarse:size-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover"
          onPress={dismiss}
        >
          <Icon name="close" class="size-4" />
        </View>
      </DialogContent>
    </Dialog>
  );
}
