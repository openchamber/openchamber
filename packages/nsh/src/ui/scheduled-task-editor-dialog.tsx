import { Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";

import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";

import { t } from "../lib/i18n";
import { CommandAutocomplete } from "./command-autocomplete";
import { AgentSelector } from "./commands-agent-selector";
import { Button } from "./button";
import { cx } from "./class-names";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog/dialog";
import { FileMentionAutocomplete } from "./file-mention-autocomplete";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { ModelSelector } from "./model-selector";
import { BranchSelector } from "./multirun-branch-selector";
import { NumberInput } from "./number-input/number-input";
import { CheckRow } from "./scheduled-task-check-row";
import type { ScheduledTaskEditorSources, ScheduledTaskTargets } from "./scheduled-task-editor-sources";
import { FieldLabel, ScheduledTaskCheckField } from "./scheduled-task-editor-fields";
import { ScheduledTaskTargetPicker } from "./scheduled-task-target-picker";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Select } from "./select";
import { SettingsStackedField } from "./settings-section";
import { SnippetAutocomplete } from "./snippet-autocomplete";
import { ScheduledTaskPromptField } from "./scheduled-task-prompt-field";
import { TooltipContent, TooltipView } from "./tooltip";
import { EDITOR_TOGGLE_BUTTON_CLASS, META, MICRO, createScheduleFields } from "./scheduled-task-schedule-fields";
import { createTaskEditor } from "./scheduled-task-editor-state";

export type ScheduledTaskScopeOption = { id: string; label: JSX.Element; title?: string };

export type ScheduledTaskEditorDialogProps = ScheduledTaskEditorSources & {
  open: boolean;
  task: ScheduledTask | null;
  projectId: string;
  scopes: ScheduledTaskScopeOption[];
  onOpenChange: (open: boolean) => void;
  onSave: (draft: Partial<ScheduledTask>, projectId: string) => Promise<void>;
  targetsOf?: (projectId: string) => ScheduledTaskTargets;
  isGitRepository?: (projectPath: string | null) => boolean | undefined;
  testID?: string;
};
const AUTOCOMPLETE_STYLE = { left: 0, top: "auto", bottom: "100%", marginBottom: 6, maxWidth: "100%" } as const;

export function ScheduledTaskEditorDialog(props: ScheduledTaskEditorDialogProps) {
  const editor = createTaskEditor(props);
  const {
    draft, live, projectId, variantOptions, part, update, changeProject, isMobile, projectPath, isGitRepositoryAt, setPromptValue,
    updateAutocompleteState, promptHeight, showCommandAutocomplete, commandQuery, handleCommandSelect, showFileMention, mentionQuery,
    handleFileSelect, handleAgentSelect, showSnippetAutocomplete, snippetQuery, handleSnippetSelect, saving, handleSubmit,
  } = editor;

  const scheduleFields = createScheduleFields(editor, props);
  const { targets, scheduleKinds, scheduleKindLabel, schedule, isScheduleKind, repeatingFields, onceFields, cronFields, execution, selectedVariant } = scheduleFields;

  const formBody = () => (
    <View testID={part("form")} class="flex-col gap-5">
      <If when={props.scopes.length > 1}>
        <SettingsStackedField label={t("sessions.scheduledTasks.dialog.project.label")}>
          <Select
            testID={part("project")}
            label={t("sessions.scheduledTasks.dialog.project.label")}
            options={props.scopes.map((scope) => ({ value: scope.id, title: scope.title ?? scope.id }))}
            renderOption={(option) => props.scopes.find((scope) => scope.id === option.value)?.label ?? null}
            renderValue={(option) => (option ? props.scopes.find((scope) => scope.id === option.value)?.label ?? null : null)}
            value={projectId()}
            onValueChange={changeProject}
          />
        </SettingsStackedField>
      </If>
      <SettingsStackedField label={t("sessions.scheduledTasks.editor.sessionMode")}>
        <Select
          testID={part("session-mode")}
          label={t("sessions.scheduledTasks.editor.sessionMode")}
          options={[
            { value: "new", title: t("sessions.scheduledTasks.editor.newSession") },
            { value: "existing", title: t("sessions.scheduledTasks.editor.existingSession") },
          ]}
          value={draft().sessionMode}
          onValueChange={(value: string) => update((prev) => ({ ...prev, sessionMode: value === "existing" ? "existing" : "new" }))}
        />
      </SettingsStackedField>
      <If when={draft().sessionMode === "existing"}>
        <SettingsStackedField label={t("sessions.scheduledTasks.editor.targetSession")} info={t("sessions.scheduledTasks.editor.targetHint")}>
          <ScheduledTaskTargetPicker
            value={draft().targetSessionId}
            eligible={targets().eligible}
            known={targets().known}
            load={targets().load}
            isMobile={isMobile()}
            onSelect={(targetSessionId: string) => update((prev) => ({ ...prev, targetSessionId }))}
          />
          <If when={targets().load === "error"}>
            <View testID={part("target-error")} class="flex-row items-center gap-2 text-muted-foreground">
              <Text class={META}>{t("sessions.scheduledTasks.editor.targetLoadFailed")}</Text>
              <Button testID={part("target-retry")} variant="ghost" size="xs" onPress={targets().retry}>
                <Text>{t("sessions.scheduledTasks.editor.targetRetry")}</Text>
              </Button>
            </View>
          </If>
        </SettingsStackedField>
      </If>
      <View class="flex-col gap-x-4 gap-y-3 sm:flex-row">
        <View class="flex-col gap-1 sm:flex-1">
          <FieldLabel required>{t("sessions.scheduledTasks.editor.taskName.label")}</FieldLabel>
          <Input
            testID={part("name")}
            value={draft().name}
            onChange={(name: string) => update((prev) => ({ ...prev, name }))}
            maxLength={80}
            label={t("sessions.scheduledTasks.editor.taskName.label")}
            placeholder={t("sessions.scheduledTasks.editor.taskName.placeholder")}
            class="w-full sm:max-w-[220px]"
          />
        </View>
        <View class="flex-col gap-1 sm:flex-1">
          <FieldLabel>{t("sessions.scheduledTasks.editor.scheduleType.label")}</FieldLabel>
          <Select
            testID={part("schedule-kind")}
            label={t("sessions.scheduledTasks.editor.scheduleType.label")}
            options={scheduleKinds.map((kind) => ({ value: kind, title: scheduleKindLabel(kind) }))}
            value={schedule().kind}
            triggerClass="w-fit max-w-full"
            onValueChange={(value: string) => {
              if (!isScheduleKind(value)) return;
              update((prev) => ({
                ...prev,
                schedule: {
                  ...prev.schedule,
                  kind: value,
                  cronExpression: value === "cron" && !prev.schedule.cronExpression ? "0 * * * *" : prev.schedule.cronExpression,
                },
              }));
            }}
          />
        </View>
      </View>

      <If
        when={schedule().kind === "cron"}
        else={<If when={schedule().kind === "once"} else={repeatingFields()}>{onceFields()}</If>}
      >
        {cronFields()}
      </If>

      <If when={draft().sessionMode === "new" && Boolean(projectPath()?.trim())}>
        <View testID={part("worktree")} class="flex-col gap-1">
          <CheckRow
            testID={part("worktree-toggle")}
            checked={draft().runInWorktree}
            onChange={(runInWorktree) => update((prev) => ({ ...prev, runInWorktree }))}
            label={t("sessions.scheduledTasks.editor.worktree.label")}
          />
          <Text class={cx(META, "text-muted-foreground")}>{t("sessions.scheduledTasks.editor.worktree.hint")}</Text>
          <If when={draft().runInWorktree}>
            <View class="flex-col gap-1">
              <View class="flex-col gap-1">
                <FieldLabel>{t("sessions.scheduledTasks.editor.worktree.baseBranch.label")}</FieldLabel>
                <BranchSelector
                  directory={projectPath()}
                  value={draft().baseBranch}
                  onChange={(branch: string) => update((prev) => ({ ...prev, baseBranch: branch }))}
                  branchOptions={live?.branches()}
                  rootBranch={live?.rootBranch()}
                  class="w-fit"
                />
                <If when={isGitRepositoryAt(projectPath()) === false}>
                  <Text class={cx(META, "text-muted-foreground")}>{t("sessions.scheduledTasks.editor.worktree.notRepo")}</Text>
                </If>
              </View>
              <CheckRow
                testID={part("cleanup-toggle")}
                checked={draft().cleanupWorktree}
                onChange={(cleanupWorktree) => update((prev) => ({ ...prev, cleanupWorktree }))}
                label={t("sessions.scheduledTasks.editor.worktree.cleanup.label")}
              />
              <Text class={cx(META, "text-muted-foreground")}>
                {draft().cleanupWorktree
                  ? t("sessions.scheduledTasks.editor.worktree.cleanup.hint")
                  : t("sessions.scheduledTasks.editor.worktree.cleanup.keepHint")}
              </Text>
            </View>
          </If>
        </View>
      </If>

      <CheckRow
        testID={part("use-defaults")}
        checked={execution().useDefaults}
        onChange={(useDefaults) => update((prev) => ({ ...prev, execution: { ...prev.execution, useDefaults } }))}
        label={t("sessions.scheduledTasks.editor.useDefaults.label")}
      />

      <If when={!execution().useDefaults}>
        <View class="flex-col gap-5">
          <View class="flex-col gap-x-4 gap-y-3 sm:flex-row">
            <View class="min-w-0 flex-col gap-1 sm:flex-1">
              <FieldLabel required>{t("sessions.scheduledTasks.editor.model.label")}</FieldLabel>
              <View class="flex-row">
                <ModelSelector
                  providerId={execution().providerID}
                  modelId={execution().modelID}
                  onChange={(providerID: string, modelID: string) => update((prev) => ({
                    ...prev,
                    execution: { ...prev.execution, providerID, modelID, variant: "" },
                  }))}
                />
              </View>
            </View>
            <View class="min-w-0 flex-col gap-1 sm:flex-1">
              <FieldLabel>{t("sessions.scheduledTasks.editor.thinkingLevel.label")}</FieldLabel>
              <Select
                testID={part("variant")}
                label={t("sessions.scheduledTasks.editor.thinkingLevel.label")}
                options={[
                  { value: "__default", title: t("sessions.scheduledTasks.editor.thinkingLevel.default") },
                  ...variantOptions().map((variant) => ({ value: variant, title: variant })),
                ]}
                value={selectedVariant()}
                disabled={variantOptions().length === 0}
                triggerClass="w-fit max-w-full"
                onValueChange={(value: string) => update((prev) => ({
                  ...prev,
                  execution: { ...prev.execution, variant: value === "__default" ? "" : value },
                }))}
              />
            </View>
          </View>
          <View class="min-w-0 flex-col gap-1">
            <FieldLabel>{t("sessions.scheduledTasks.editor.agent.label")}</FieldLabel>
            <AgentSelector
              agentName={execution().agent}
              filter={(agent: { mode?: string }) => isPrimaryMode(agent.mode)}
              onChange={(agent: string) => update((prev) => ({ ...prev, execution: { ...prev.execution, agent } }))}
            />
          </View>
        </View>
      </If>
      <If when={execution().useDefaults}>
        <Text testID={part("defaults-hint")} class={cx(META, "text-muted-foreground")}>
          {draft().sessionMode === "existing" ? t("sessions.scheduledTasks.editor.targetHint") : t("sessions.scheduledTasks.editor.useDefaults.hint")}
        </Text>
      </If>

      <ScheduledTaskCheckField
        value={execution().check}
        onChange={(check: string) => update((prev) => ({ ...prev, execution: { ...prev.execution, check } }))}
      />

      <View class="flex-col gap-1">
        <FieldLabel required>{t("sessions.scheduledTasks.editor.prompt.label")}</FieldLabel>
        <View class="relative">
          <ScheduledTaskPromptField
            testID={part("prompt")}
            value={execution().prompt}
            onChange={(nextPrompt: string) => {
              setPromptValue(nextPrompt);
              updateAutocompleteState(nextPrompt, nextPrompt.length);
            }}
            height={promptHeight}
          />
          {showCommandAutocomplete() ? (
            <CommandAutocomplete
              searchQuery={commandQuery()}
              onCommandSelect={handleCommandSelect}
              onClose={() => showCommandAutocomplete.set(false)}
              style={AUTOCOMPLETE_STYLE}
            />
          ) : null}
          {showFileMention() ? (
            <FileMentionAutocomplete
              searchQuery={mentionQuery()}
              onFileSelect={handleFileSelect}
              onAgentSelect={handleAgentSelect}
              onClose={() => showFileMention.set(false)}
              style={AUTOCOMPLETE_STYLE}
            />
          ) : null}
          {showSnippetAutocomplete() ? (
            <SnippetAutocomplete
              searchQuery={snippetQuery()}
              onSnippetSelect={handleSnippetSelect}
              onClose={() => showSnippetAutocomplete.set(false)}
              style={AUTOCOMPLETE_STYLE}
            />
          ) : null}
        </View>
      </View>

      <If when={draft().sessionMode === "new" && execution().goalEnabled}>
        <View testID={part("goal-budget")} class="flex-row flex-wrap items-center gap-x-8 gap-y-2">
          <CheckRow
            testID={part("goal-budget-toggle")}
            checked={execution().goalTokenBudget !== null}
            onChange={(hasBudget) => update((prev) => ({
              ...prev,
              execution: { ...prev.execution, goalTokenBudget: hasBudget ? 200_000 : null },
            }))}
            label={t("sessions.scheduledTasks.editor.goal.budgetLabel")}
            ariaLabel={t("sessions.scheduledTasks.editor.goal.budgetAria")}
          />
          <If when={execution().goalTokenBudget !== null}>
            <NumberInput
              testID={part("goal-budget-value")}
              value={execution().goalTokenBudget}
              onValueChange={(value: number) => {
                if (Number.isFinite(value) && value > 0) {
                  update((prev) => ({ ...prev, execution: { ...prev.execution, goalTokenBudget: Math.floor(value) } }));
                }
              }}
              min={1000}
              max={100000000}
              step={50000}
            />
          </If>
        </View>
      </If>
    </View>
  );

  const footerRow = () => (
    <View testID={part("footer")} class="flex-row items-center justify-between gap-3">
      <View class="flex-row">
        <CheckRow
          testID={part("enabled")}
          checked={draft().enabled}
          onChange={(enabled) => update((prev) => ({ ...prev, enabled }))}
          label={t("sessions.scheduledTasks.editor.enabled.label")}
          ariaLabel={t("sessions.scheduledTasks.editor.enabled.aria")}
        />
      </View>
      <View class="flex-row items-center gap-2">
        <If when={draft().sessionMode === "new"}>
          <View class="flex-row items-center gap-2">
            <TooltipView
              testID={part("auto-accept")}
              role="button"
              focusable
              class={EDITOR_TOGGLE_BUTTON_CLASS}
              onPress={() => update((prev) => ({
                ...prev,
                execution: { ...prev.execution, permissionAutoAccept: !prev.execution.permissionAutoAccept },
              }))}
              accessibilityState={{ pressed: execution().permissionAutoAccept }}
              accessibilityLabel={t("sessions.scheduledTasks.editor.permissionAutoAccept.aria")}
              tooltip={<TooltipContent side="top" sideOffset={6}><Text>{t("sessions.scheduledTasks.editor.permissionAutoAccept.label")}</Text></TooltipContent>}
            >
              <Icon name={execution().permissionAutoAccept ? "shield-check" : "shield-user"} class={cx("h-[18px] w-[18px]", execution().permissionAutoAccept && "text-status-info")} />
            </TooltipView>
            <TooltipView
              testID={part("goal")}
              role="button"
              focusable
              class={cx(EDITOR_TOGGLE_BUTTON_CLASS, execution().goalEnabled && "text-status-info")}
              onPress={() => update((prev) => ({
                ...prev,
                execution: { ...prev.execution, goalEnabled: !prev.execution.goalEnabled },
              }))}
              accessibilityState={{ pressed: execution().goalEnabled }}
              accessibilityLabel={t("sessions.scheduledTasks.editor.goal.aria")}
              tooltip={<TooltipContent side="top" sideOffset={6}><Text>{t("sessions.scheduledTasks.editor.goal.label")}</Text></TooltipContent>}
            >
              <Icon name={execution().goalEnabled ? "target-fill" : "target"} class="h-[18px] w-[18px]" />
            </TooltipView>
          </View>
        </If>
        <Button testID={part("cancel")} variant="ghost" size="sm" onPress={() => props.onOpenChange(false)} disabled={saving()}>
          <Text>{t("sessions.scheduledTasks.editor.actions.cancel")}</Text>
        </Button>
        <Button testID={part("save")} size="sm" onPress={() => void handleSubmit()} disabled={saving()}>
          <Text>{saving() ? t("sessions.scheduledTasks.editor.actions.saving") : t("sessions.scheduledTasks.editor.actions.save")}</Text>
        </Button>
      </View>
    </View>
  );

  const title = () => props.task ? t("sessions.scheduledTasks.editor.title.edit") : t("sessions.scheduledTasks.editor.title.new");
  const description = () => t("sessions.scheduledTasks.editor.description");

  return () => {
    if (isMobile()) {
      return (
        <MobileOverlayPanel
          testID={props.testID}
          open={props.open}
          title={title()}
          onClose={() => props.onOpenChange(false)}
          contentMaxHeight={640}
          renderHeader={(closeButton) => (
            <View class="flex-col gap-1 border-b border-edge-muted px-3 py-2">
              <View class="flex-row items-center justify-between gap-2">
                <Text role="header" class="text-[13.5px] leading-[20px] font-semibold text-foreground">{title()}</Text>
                {closeButton}
              </View>
              <Text class={cx(MICRO, "text-muted-foreground")}>{description()}</Text>
            </View>
          )}
          footer={footerRow()}
        >
          {formBody()}
        </MobileOverlayPanel>
      );
    }

    return (
      <Dialog open={props.open} onOpenChange={props.onOpenChange}>
        <DialogContent
          testID={props.testID}
          accessibilityDescription={description()}
          class={`max-w-[720px] w-[${windowSize().width * 0.9}px] h-[680px] max-h-[${Math.round(windowSize().height * 0.85)}px] gap-0 p-0 overflow-hidden`}
        >
          <View class="shrink-0 px-4 pt-5 pb-3 sm:px-6">
            <View class="mx-auto w-full max-w-2xl">
              <DialogTitle testID={part("title")} class="items-start font-medium" textClass="text-[13.5px] leading-none max-[1025px]:pointer-coarse:text-[16px]">{title()}</DialogTitle>
              <DialogDescription testID={part("description")} class="mt-0.5 items-start">{description()}</DialogDescription>
            </View>
          </View>
          <ScrollableOverlay outerClass="flex-1 min-h-0" useScrollShadow scrollShadowSize={64} hideTopScrollShadow>
            <View class="mx-auto w-full max-w-2xl px-4 pb-5 sm:px-6">{formBody()}</View>
          </ScrollableOverlay>
          <View class="shrink-0 px-4 py-3 sm:px-6">
            <View class="mx-auto w-full max-w-2xl">{footerRow()}</View>
          </View>
        </DialogContent>
      </Dialog>
    );
  };
}
