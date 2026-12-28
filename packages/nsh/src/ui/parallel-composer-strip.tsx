import { effect, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { ParallelComposer } from "@/components/chat/composer/parallel/useParallelComposer";
import type { useActiveSpaceTarget } from "@/lib/spaces/space-model-offer";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { dropdownTriggerVariants } from "./dropdown-trigger/dropdown-trigger";
import { FusionIcon } from "./fusion-icon";
import { Icon } from "./icon";
import { ModelEffortMenu } from "./model-effort-menu";
import { ModelMultiSelect, type ModelSelectionWithId } from "./model-multi-select";
import { BranchSelector } from "./multirun-branch-selector";
import type { BranchSelectorProps } from "./multirun-branch-selector";
import { ProviderLogo } from "./provider-logo";
import { SettingsRadioGroup, SettingsRadioOption } from "./settings-section";
import { Textarea } from "./textarea";
import { TooltipContent, TooltipPressable, TooltipView } from "./tooltip";

type Project = { id: string; path: string };
type SpaceTarget = ReturnType<typeof useActiveSpaceTarget>;

const MICRO = "text-[12px] leading-[17px]";
const tip = (text: string) => <TooltipContent side="top" sideOffset={6}><Text>{text}</Text></TooltipContent>;

function SettingsColumnBlock(props: { title: string; children: JSX.Element }) {
  return (
    <View class="flex-col gap-2">
      <Text role="header" class="text-[12.5px] leading-[18px] font-semibold text-foreground">{props.title}</Text>
      {props.children}
    </View>
  );
}

function LaunchSettingsDialog(props: {
  parallel: ParallelComposer;
  project: Project | null;
  isGitRepository: boolean | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  spaceTarget?: SpaceTarget;
  branchOptions?: BranchSelectorProps["branchOptions"];
  rootBranch?: BranchSelectorProps["rootBranch"];
  testID?: string;
}) {
  const setupDraft = signal("");
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  effect(() => {
    if (props.open) setupDraft.set((props.parallel.state?.setupCommands ?? []).join("\n"));
  });

  return () => {
    const state = props.parallel.state;
    if (!state) return null;
    const parallel = props.parallel;
    const firstModel = state.variants[state.active]?.models[0];
    const judge = state.fuse ?? (firstModel
      ? { providerID: firstModel.providerID, modelID: firstModel.modelID, variant: firstModel.variant, displayName: firstModel.displayName }
      : null);
    const judgeSelection: ModelSelectionWithId[] = judge ? [{ ...judge, instanceId: `${judge.providerID}:${judge.modelID}` }] : [];
    const close = () => {
      if (state.isolate) parallel.setSetupCommands(setupDraft().split("\n").map((line) => line.trim()).filter(Boolean));
      props.onOpenChange(false);
    };
    return (
      <Dialog open={props.open} onOpenChange={(next) => { if (!next) close(); }}>
        <DialogContent testID={props.testID} class="max-w-3xl overflow-visible" clipsPopups={false} accessibilityDescription={t("chat.parallel.settings.title")}>
          <DialogHeader>
            <DialogTitle>{t("chat.parallel.settings.title")}</DialogTitle>
          </DialogHeader>
          <View class="flex-row flex-wrap gap-x-10 gap-y-6">
            <View class="min-w-[17.5rem] flex-1 flex-col gap-5">
              <SettingsColumnBlock title={t("chat.parallel.settings.whereTitle")}>
                <SettingsRadioGroup accessibilityLabel={t("chat.parallel.settings.whereTitle")}>
                  <SettingsRadioOption
                    testID={part("where-shared")}
                    selected={!state.isolate}
                    onSelect={() => parallel.setIsolate(false)}
                    label={t("chat.parallel.settings.whereShared")}
                    description={t("chat.parallel.settings.whereSharedHint")}
                  />
                  <SettingsRadioOption
                    testID={part("where-worktrees")}
                    selected={state.isolate}
                    onSelect={() => parallel.setIsolate(true)}
                    disabled={props.isGitRepository === false}
                    label={t("chat.parallel.settings.whereWorktrees")}
                    description={t("chat.parallel.settings.whereWorktreesHint")}
                  />
                </SettingsRadioGroup>
              </SettingsColumnBlock>
              <SettingsColumnBlock title={t("chat.parallel.settings.baseBranchTitle")}>
                <BranchSelector
                  directory={props.project?.path ?? null}
                  branchOptions={props.branchOptions}
                  rootBranch={props.rootBranch}
                  value={state.baseBranch}
                  onChange={parallel.setBaseBranch}
                  disabled={!state.isolate}
                  class="w-full"
                />
              </SettingsColumnBlock>
              <SettingsColumnBlock title={t("chat.parallel.settings.setupTitle")}>
                <Text class={cx(MICRO, "text-muted-foreground")}>{t("chat.parallel.setup.dialogDescription")}</Text>
                <Textarea
                  testID={part("setup")}
                  value={setupDraft()}
                  onChange={(value) => setupDraft.set(value)}
                  disabled={!state.isolate}
                  accessibilityLabel={t("chat.parallel.settings.setupTitle")}
                  placeholder="bun install"
                  class={cx("min-h-[72px] font-mono", MICRO)}
                />
              </SettingsColumnBlock>
            </View>
            <View class="min-w-[17.5rem] flex-1 flex-col gap-5">
              <SettingsColumnBlock title={t("chat.parallel.settings.fusionTitle")}>
                <SettingsRadioGroup accessibilityLabel={t("chat.parallel.settings.fusionTitle")}>
                  <SettingsRadioOption
                    testID={part("fusion-off")}
                    selected={!state.fuse}
                    onSelect={() => parallel.setFuse(null)}
                    label={t("chat.parallel.settings.fusionOff")}
                    description={t("chat.parallel.settings.fusionOffHint")}
                  />
                  <SettingsRadioOption
                    testID={part("fusion-auto")}
                    selected={Boolean(state.fuse)}
                    onSelect={() => { if (!state.fuse && judge) parallel.setFuse(judge); }}
                    disabled={!judge}
                    label={t("chat.parallel.settings.fusionAuto")}
                    description={t("chat.parallel.settings.fusionAutoHint")}
                  />
                </SettingsRadioGroup>
              </SettingsColumnBlock>
              <SettingsColumnBlock title={t("chat.parallel.settings.judgeTitle")}>
                <View
                  accessibilityState={{ disabled: !state.fuse }}
                  class={cx("flex-row flex-wrap items-center gap-1.5", !state.fuse && "pointer-events-none opacity-50")}
                >
                  <ModelMultiSelect
                    selectedModels={judgeSelection}
                    onAdd={(model: ModelSelectionWithId) => parallel.setFuse({ providerID: model.providerID, modelID: model.modelID, displayName: model.displayName })}
                    onUpdate={(_index: number, model: ModelSelectionWithId) => parallel.setFuse({ providerID: model.providerID, modelID: model.modelID, displayName: model.displayName })}
                    onRemove={() => parallel.setFuse(null)}
                    maxModels={1}
                    showChips={false}
                    spaceTarget={props.spaceTarget}
                    dropdownSide="bottom"
                    addButtonLabel={judge ? judge.displayName || judge.modelID : t("multirun.fusion.model.placeholder")}
                    triggerIcon={judge ? <ProviderLogo providerId={judge.providerID} class="me-1 size-3.5" /> : undefined}
                  />
                  {judge ? (
                    <ModelEffortMenu
                      appearance="trigger"
                      providerID={judge.providerID}
                      modelID={judge.modelID}
                      variant={judge.variant}
                      disabled={!state.fuse}
                      onChange={(variant: string | undefined) => { if (state.fuse) parallel.setFuse({ ...state.fuse, variant }); }}
                    />
                  ) : null}
                </View>
              </SettingsColumnBlock>
              <SettingsColumnBlock title={t("chat.parallel.settings.variantsTitle")}>
                <Text class={cx(MICRO, "text-muted-foreground")}>{t("chat.parallel.settings.variantsDescription")}</Text>
                <View class="flex-row">
                  <Button
                    testID={part("add-variant")}
                    variant="outline"
                    size="sm"
                    onPress={() => {
                      close();
                      parallel.addVariant();
                    }}
                  >
                    <Icon name="add" class="size-3.5" />
                    <Text>{t("chat.parallel.settings.addVariant")}</Text>
                  </Button>
                </View>
              </SettingsColumnBlock>
            </View>
          </View>
          <DialogFooter>
            <Button testID={part("done")} onPress={close} label={t("chat.parallel.settings.done")} />
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  };
}

export type ParallelComposerStripProps = {
  parallel: ParallelComposer;
  project: Project | null;
  spaceTarget?: SpaceTarget;
  inSpace?: boolean;
  isGitRepository?: boolean | null;
  branchOptions?: BranchSelectorProps["branchOptions"];
  rootBranch?: BranchSelectorProps["rootBranch"];
  resolveSetupCommands?: (project: Project) => Promise<string[]>;
  testID?: string;
};

export function ParallelComposerStrip(props: ParallelComposerStripProps) {
  const settingsOpen = signal(false);
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const isGitRepository = () => (props.inSpace ? false : props.isGitRepository ?? null);

  effect(() => {
    if (isGitRepository() === false && props.parallel.state?.isolate) props.parallel.setIsolate(false);
  });

  effect(() => {
    const state = props.parallel.state;
    const project = props.project;
    const resolve = props.resolveSetupCommands;
    if (!project || !resolve || !state?.isolate || state.setupCommands !== null) return undefined;
    let cancelled = false;
    resolve(project).then(
      (commands) => { if (!cancelled) props.parallel.setSetupCommands(commands); },
      () => { if (!cancelled) props.parallel.setSetupCommands([]); },
    );
    return () => { cancelled = true; };
  });

  return () => {
    const parallel = props.parallel;
    const state = parallel.state;
    if (!state) return null;
    const active = state.variants[state.active];
    const summary = [
      state.isolate ? t("chat.parallel.isolation.worktrees") : t("chat.parallel.isolation.shared"),
      state.fuse ? t("chat.parallel.fuse.judge", { model: state.fuse.displayName || state.fuse.modelID }) : t("chat.parallel.fuse.off"),
    ].join(" · ");

    return (
      <View testID={props.testID} class="relative z-10 flex-col gap-1.5 px-3 pt-2.5">
        {state.variants.length > 1 ? (
          <View testID={part("variants")} role="tablist" accessibilityLabel={t("chat.parallel.variant.tabsAria")} class="flex-row flex-wrap items-center gap-1">
            {state.variants.map((variant, index) => {
              const runs = variant.models.reduce((total, model) => total + model.count, 0);
              const selected = index === state.active;
              return (
                <View
                  testID={part(`variant-${index}`)}
                  class={cx(
                    "h-6 flex-row items-center gap-1 rounded-md border ps-2 pe-1",
                    MICRO,
                    selected ? "border-interactive-border-hover bg-interactive-selection/40 text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  <TooltipView
                    testID={part(`variant-${index}-tab`)}
                    role="tab"
                    focusable
                    accessibilityState={{ selected }}
                    tooltip={tip(t("contextTooltips.chat.parallelVariant"))}
                    onPress={() => parallel.switchVariant(index)}
                    class="flex-row items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Text class="font-semibold">{variant.id}</Text>
                    <Text class="text-muted-foreground">
                      {runs === 1 ? t("chat.parallel.variant.runsSingle", { count: runs }) : t("chat.parallel.variant.runsPlural", { count: runs })}
                    </Text>
                  </TooltipView>
                  <TooltipView
                    testID={part(`variant-${index}-remove`)}
                    role="button"
                    accessibilityLabel={t("chat.parallel.variant.removeAria", { variant: variant.id })}
                    tooltip={tip(t("chat.parallel.variant.removeAria", { variant: variant.id }))}
                    onPress={() => parallel.removeVariant(index)}
                    class="size-4 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                  >
                    <Icon name="close" class="size-3" />
                  </TooltipView>
                </View>
              );
            })}
            <TooltipView class="flex-row" tooltip={tip(t("chat.parallel.settings.addVariant"))}>
              <Button
                testID={part("add-variant")}
                variant="ghost"
                size="icon"
                class="size-6"
                onPress={parallel.addVariant}
                accessibilityLabel={t("chat.parallel.settings.addVariant")}
              >
                <Icon name="add" class="size-3.5" />
              </Button>
            </TooltipView>
          </View>
        ) : null}

        <View testID={part("models")} class="flex-row flex-wrap items-center gap-1.5">
          {(active?.models ?? []).map((model, index) => {
            const name = model.displayName || model.modelID;
            return (
              <View
                testID={part(`model-${index}`)}
                class={cx("h-6 flex-row items-center gap-1 rounded-md border border-border bg-surface-elevated ps-1.5 pe-0.5 text-foreground", MICRO)}
              >
                <ProviderLogo providerId={model.providerID} class="size-3.5" />
                <View class="max-w-[10rem] flex-row"><Text class="min-w-0 shrink truncate">{name}</Text></View>
                <ModelEffortMenu
                  providerID={model.providerID}
                  modelID={model.modelID}
                  variant={model.variant}
                  onChange={(variant: string | undefined) => parallel.setModelVariant(index, variant)}
                  tooltip={t("contextTooltips.panel.chooseEffort")}
                />
                {model.count > 1 ? <Text class="font-semibold text-primary-base">{`×${model.count}`}</Text> : null}
                <TooltipView
                  testID={part(`model-${index}-increment`)}
                  role="button"
                  accessibilityLabel={t("chat.parallel.models.increment", { model: name })}
                  tooltip={tip(t("chat.parallel.models.increment", { model: name }))}
                  onPress={() => parallel.incrementModel(index)}
                  class="size-4 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                >
                  <Icon name="add" class="size-3" />
                </TooltipView>
                <TooltipView
                  testID={part(`model-${index}-decrement`)}
                  role="button"
                  accessibilityLabel={t("chat.parallel.models.decrement", { model: name })}
                  tooltip={tip(t("chat.parallel.models.decrement", { model: name }))}
                  onPress={() => parallel.decrementModel(index)}
                  class="size-4 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                >
                  <Icon name="close" class="size-3" />
                </TooltipView>
              </View>
            );
          })}
          <ModelMultiSelect
            selectedModels={[]}
            onAdd={(model: ModelSelectionWithId) => parallel.addModel({ providerID: model.providerID, modelID: model.modelID, variant: model.variant, displayName: model.displayName })}
            onRemove={() => undefined}
            maxModels={1}
            showChips={false}
            spaceTarget={props.spaceTarget}
            dropdownSide="top"
            portal
            addButtonClassName="h-6 min-h-6 w-6 justify-center px-0"
            addButtonLabel=""
            addButtonAriaLabel={t("chat.parallel.models.add")}
            addButtonTooltip={t("chat.parallel.models.add")}
            triggerIcon={<Icon name="add" class="size-3.5" />}
          />
          <View class="flex-1" />
          <TooltipView class="min-w-0 shrink flex-row" tooltip={tip(t("contextTooltips.chat.parallelSettings"))}>
            <TooltipPressable
              testID={part("settings")}
              role="button"
              focusable
              accessibilityLabel={t("chat.parallel.settings.openAria", { summary })}
              onPress={() => settingsOpen.set(true)}
              class={cx(dropdownTriggerVariants(), "max-w-[18rem] gap-1.5")}
            >
              {state.fuse ? <FusionIcon class="size-3.5 text-primary-base" /> : <Icon name="settings-3" />}
              <Text class="min-w-0 shrink truncate">{summary}</Text>
            </TooltipPressable>
          </TooltipView>
          <TooltipView class="flex-row" tooltip={tip(t("chat.parallel.exit"))}>
            <Button
              testID={part("exit")}
              variant="ghost"
              size="icon"
              class="size-6"
              onPress={parallel.exit}
              accessibilityLabel={t("chat.parallel.exit")}
            >
              <Icon name="close" class="size-3.5" />
            </Button>
          </TooltipView>
        </View>

        <LaunchSettingsDialog
          testID={part("dialog")}
          parallel={parallel}
          project={props.project}
          isGitRepository={isGitRepository()}
          open={settingsOpen()}
          onOpenChange={(open) => settingsOpen.set(open)}
          spaceTarget={props.spaceTarget}
          branchOptions={props.branchOptions}
          rootBranch={props.rootBranch}
        />
      </View>
    );
  };
}
