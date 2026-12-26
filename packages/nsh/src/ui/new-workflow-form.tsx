import { localeSettings, Text, View } from "nsh";
import type { JSX } from "nsh";

import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import { canonicalizeTimezone } from "@/lib/timezones";
import type { NewWorkflowDraft, NewWorkflowStart } from "@/lib/workflows/newWorkflow";
import { useConfigStore } from "@/stores/useConfigStore";

import { touchType } from "../host/touch-type";
import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { AgentSelector } from "./commands-agent-selector";
import { ContextPanelHeaderToolbar } from "./context-panel-header-slot";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { ModelSelector } from "./model-selector";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Textarea } from "./textarea";
import { toast } from "./toast";

export type NewWorkflowRequest = {
  task: string;
  start: NewWorkflowStart;
  when: string;
  timezone: string;
  edit: string | null;
};

export type NewWorkflowSender = {
  directory: string;
  providerID: string;
  modelID: string;
  agent?: string;
  variant?: string;
};

export type NewWorkflowVisibleLabels = { title: string; when: string };

export type NewWorkflowFormProps = {
  directory: string;
  edit: string | null;
  form: string;
  lead?: JSX.Element;
  onDone: (sessionId: string | null) => void;
  draft?: NewWorkflowDraft;
  patchDraft?: (change: Partial<NewWorkflowDraft>) => void;
  beginDraftSubmission?: () => number;
  ownsDraftSubmission?: (submission: number) => boolean;
  startNewWorkflowSession?: (request: NewWorkflowRequest, sender: NewWorkflowSender, labels: NewWorkflowVisibleLabels, title: string) => Promise<string>;
  testID?: string;
};

const STARTS = [
  { id: "manual", labelKey: "workflows.panel.new.start.manual" },
  { id: "schedule", labelKey: "workflows.panel.new.start.schedule" },
  { id: "event", labelKey: "workflows.panel.new.start.event" },
] as const satisfies readonly { id: NewWorkflowStart; labelKey: string }[];

const EMPTY_DRAFT: NewWorkflowDraft = { task: "", start: "manual", when: "" };

const RAISED = "inset-ring-[0.5px] inset-ring-foreground/16 shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] dark:inset-ring-foreground/14 dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]";

const RECESSED = "shadow-[inset_0_1px_2px_rgba(0,0,0,0.05)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.4)]";

const LABEL = "text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground";

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const MICRO = "text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

const localTimezone = (): string => {
  try {
    return canonicalizeTimezone(localeSettings().timeZone || "UTC");
  } catch {
    return "UTC";
  }
};

export function NewWorkflowForm(props: NewWorkflowFormProps) {
  const draft = () => props.draft ?? EMPTY_DRAFT;
  const setDraft = (change: Partial<NewWorkflowDraft>) => props.patchDraft?.(change);
  const timezone = localTimezone();
  const currentProviderId = select(useConfigStore, (state) => state.currentProviderId);
  const currentModelId = select(useConfigStore, (state) => state.currentModelId);
  const currentVariant = select(useConfigStore, (state) => state.currentVariant);
  const currentAgent = select(useConfigStore, (state) => state.currentAgentName);
  const model = () => draft().model ?? { providerId: currentProviderId(), modelId: currentModelId() };
  const agent = () => draft().agent ?? currentAgent() ?? "";
  const busy = () => draft().submission !== undefined;
  const ready = () => draft().task.trim().length > 0 && Boolean(model().providerId && model().modelId) && !busy();
  let lastSubmission = 0;
  const begin = () => {
    if (props.beginDraftSubmission) return props.beginDraftSubmission();
    lastSubmission += 1;
    setDraft({ submission: lastSubmission });
    return lastSubmission;
  };
  const owns = (submission: number) => props.ownsDraftSubmission?.(submission) ?? draft().submission === submission;

  const create = async () => {
    if (!ready()) return;
    const start = props.startNewWorkflowSession;
    if (!start) return;
    const { task, when } = draft();
    const edit = props.edit;
    const submission = begin();
    const request: NewWorkflowRequest = { task, start: edit ? "manual" : draft().start, when, timezone, edit };
    const chosen = model();
    try {
      const sessionId = await start(
        request,
        {
          directory: props.directory,
          providerID: chosen.providerId,
          modelID: chosen.modelId,
          agent: agent() || undefined,
          variant: chosen.providerId === currentProviderId() && chosen.modelId === currentModelId() ? currentVariant() || undefined : undefined,
        },
        {
          title: edit ? t("workflows.panel.new.visibleEdit", { name: edit }) : t("workflows.panel.new.visibleTitle"),
          when: t("workflows.panel.new.visibleWhen"),
        },
        edit ? t("workflows.panel.new.sessionEditTitle", { name: edit }) : t("workflows.panel.new.sessionTitle"),
      );
      if (owns(submission)) props.onDone(sessionId);
    } catch (error) {
      if (!owns(submission)) return;
      toast.error(t("workflows.panel.new.failed"), { description: error instanceof Error ? error.message : undefined });
      setDraft({ submission: undefined });
    }
  };

  const testID = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);

  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <ContextPanelHeaderToolbar>
        <View class="min-w-0 flex-1 flex-row items-center gap-1.5 overflow-hidden ps-1 pe-1">
          {props.lead}
          <Text class={`min-w-0 shrink truncate font-medium text-foreground ${META}`}>
            {props.edit ? t("workflows.panel.new.editTitle", { name: props.edit }) : t("workflows.panel.new.title")}
          </Text>
        </View>
      </ContextPanelHeaderToolbar>
      <ScrollableOverlay outerClass="min-h-0 flex-1" class="px-4 py-4" disableHorizontal>
        <View class="mx-auto w-full max-w-lg flex-col gap-4">
          <View class="flex-col gap-1.5">
            <Text class={LABEL}>{t(props.edit ? "workflows.panel.new.change" : "workflows.panel.new.task")}</Text>
            <Textarea
              testID={testID("task")}
              value={draft().task}
              onChange={(task) => setDraft({ task })}
              placeholder={t(props.edit ? "workflows.panel.new.changePlaceholder" : "workflows.panel.new.taskPlaceholder")}
              accessibilityLabel={t(props.edit ? "workflows.panel.new.change" : "workflows.panel.new.task")}
              fieldMinHeight={touchType() ? 130 : 115}
              autoFocus
            />
          </View>
          {props.edit ? null : (
            <View class="flex-col gap-1.5">
              <Text class={LABEL}>{t("workflows.panel.new.start")}</Text>
              <View
                role="radiogroup"
                accessibilityLabel={t("workflows.panel.new.start")}
                class={`max-w-full flex-row flex-wrap items-center gap-0.5 self-start rounded-[9px] bg-foreground/4 p-0.5 ${RECESSED}`}
              >
                {STARTS.map((option) => (
                  <View
                    testID={testID(`start-${option.id}`)}
                    role="radio"
                    focusable
                    accessibilityState={{ checked: draft().start === option.id }}
                    onPress={() => setDraft({ start: option.id })}
                    class={cx(
                      "h-7 justify-center rounded-[7px] px-2.5 transition-colors",
                      draft().start === option.id
                        ? `${RAISED} bg-surface-background text-foreground dark:bg-surface-elevated`
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    <Text class={META}>{t(option.labelKey)}</Text>
                  </View>
                ))}
              </View>
              {draft().start === "manual" ? null : (
                <>
                  <Input
                    testID={testID("when")}
                    value={draft().when}
                    onChange={(when) => setDraft({ when })}
                    onSubmit={() => void create()}
                    placeholder={t(draft().start === "schedule" ? "workflows.panel.new.whenSchedule" : "workflows.panel.new.whenEvent")}
                    label={t("workflows.panel.new.visibleWhen")}
                  />
                  <Text class={`text-muted-foreground ${MICRO}`}>
                    {`${draft().start === "schedule" ? `${t("workflows.panel.new.timezone", { zone: timezone })} · ` : ""}${t("workflows.panel.new.triggersNote")}`}
                  </Text>
                </>
              )}
            </View>
          )}
          <View class="flex-col gap-1.5">
            <Text class={LABEL}>{t("workflows.panel.new.writer")}</Text>
            <View class="min-w-0 flex-row flex-wrap items-center gap-2">
              <AgentSelector
                agentName={agent()}
                onChange={(name: string) => setDraft({ agent: name })}
                filter={(entry: { mode?: string }) => isPrimaryMode(entry.mode)}
                directory={props.directory}
              />
              <ModelSelector
                providerId={model().providerId}
                modelId={model().modelId}
                onChange={(providerId: string, modelId: string) => setDraft({ model: { providerId, modelId } })}
                directory={props.directory}
              />
            </View>
          </View>
          <View class="rounded-[9px] bg-oc-tile px-3 py-2">
            <Text class={`text-muted-foreground ${MICRO}`}>{t(props.edit ? "workflows.panel.new.editNote" : "workflows.panel.new.note")}</Text>
          </View>
          <View class="flex-row items-center justify-end gap-2">
            <Button testID={testID("cancel")} size="sm" variant="ghost" disabled={busy()} onPress={() => props.onDone(null)} label={t("dialog.common.actions.cancel")} />
            <Button testID={testID("create")} size="sm" disabled={!ready()} onPress={() => void create()} accessibilityLabel={t("workflows.panel.new.create")}>
              <Icon name="sparkling" class="size-3.5" />
              <Text>{t("workflows.panel.new.create")}</Text>
            </Button>
          </View>
        </View>
      </ScrollableOverlay>
    </View>
  );
}
