import { signal, Text, View } from "nsh";

import { hasRightToLeftText } from "@/lib/i18n/textDirection";
import type { SavedWorkflow, SavedWorkflowTrigger, setSavedWorkflowTriggers } from "@/lib/workflows/api";

import { currentIntlLocale, direction, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import { useConfirmDialog } from "./confirm-dialog";
import { Icon } from "./icon";
import { SavedWorkflowWebhook, WebhookTriggerLine, WebhookWarning } from "./saved-workflow-webhook";
import { Switch } from "./switch";
import { toast } from "./toast";
import { TooltipContent, TooltipView, useKeyboardHint } from "./tooltip";

const formatNext = (at: number) => new DateTimeFormat(currentIntlLocale(), { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(at);
const formatLast = (at: number) => new DateTimeFormat(currentIntlLocale(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);

function TriggerLine(props: { trigger: SavedWorkflowTrigger; testID?: string }) {
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  return () => {
    const trigger = props.trigger;
    if ("webhook" in trigger) {
      return <View testID={props.testID}><WebhookTriggerLine trigger={trigger} /></View>;
    }
    const text = "cron" in trigger
      ? (trigger.timezone
        ? t("workflows.panel.triggers.cronZone", { cron: trigger.cron, zone: trigger.timezone })
        : t("workflows.panel.triggers.cron", { cron: trigger.cron }))
      : t("workflows.panel.triggers.event", { source: trigger.event });
    const next = trigger.nextFireAt ? t("workflows.panel.triggers.next", { time: formatNext(trigger.nextFireAt) }) : null;
    const errorStart = trigger.error?.match(/\p{L}/u)?.[0];
    return (
      <View testID={props.testID} class="min-w-0">
        <View class="min-w-0 flex-row items-center gap-1.5 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
          <Icon name={"cron" in trigger ? "calendar-schedule" : "flashlight"} class="size-3 shrink-0" />
          <Text testID={id("label")} class="min-w-0 shrink truncate" style={{ direction: direction() }}>{text}</Text>
          {next ? <>
            <Text testID={id("separator")} class="opacity-60" accessibilityElementsHidden>·</Text>
            <Text testID={id("next")} class="shrink-0 text-foreground">{next}</Text>
          </> : null}
        </View>
        {trigger.error ? (
          <Text
            testID={id("error")}
            class="truncate ps-4 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error"
            style={{ direction: errorStart ? hasRightToLeftText(errorStart) ? "rtl" : "ltr" : "inherit" }}
            tooltip={<TooltipContent><Text>{trigger.error}</Text></TooltipContent>}
          >
            {trigger.error}
          </Text>
        ) : null}
      </View>
    );
  };
}

function LastFire(props: { fire: NonNullable<SavedWorkflow["lastFire"]>; testID?: string }) {
  return () => {
    const fire = props.fire;
    const time = formatLast(fire.at);
    const reason = fire.reason ?? "";
    const text = fire.outcome === "started"
      ? t("workflows.panel.triggers.lastStarted", { time })
      : fire.outcome === "queued"
        ? t("workflows.panel.triggers.lastQueued", { time, reason })
        : fire.outcome === "skipped"
          ? t("workflows.panel.triggers.lastSkipped", { time, reason })
          : t("workflows.panel.triggers.lastFailed", { time, reason });
    const tone = fire.outcome === "started" || fire.outcome === "queued" ? "" : fire.outcome === "failed" ? "text-status-error" : "text-status-warning";
    return (
      <View
        testID={props.testID}
        class="min-w-0 flex-row items-center gap-1.5 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
        tooltip={<TooltipContent><Text>{text}</Text></TooltipContent>}
      >
        <Icon name="history" class={`size-3 shrink-0 ${tone}`} />
        <Text class="min-w-0 shrink truncate" style={{ direction: direction() }}>{text}</Text>
      </View>
    );
  };
}

export type SavedWorkflowTriggersProps = {
  directory: string;
  workflow: SavedWorkflow;
  setSavedWorkflowTriggers?: typeof setSavedWorkflowTriggers;
  loadSavedWorkflows?: (directory: string) => Promise<void>;
  testID?: string;
};

export function SavedWorkflowTriggers(props: SavedWorkflowTriggersProps) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const { confirm, dialog } = useConfirmDialog({
    get cancel() { return t("dialog.common.actions.cancel"); },
  }, id("confirm"));
  const pending = signal(false);
  const hint = useKeyboardHint();

  const toggle = async (enabled: boolean) => {
    const { directory, workflow, setSavedWorkflowTriggers, loadSavedWorkflows } = props;
    if (enabled) {
      const confirmed = await confirm({
        title: t("workflows.panel.triggers.confirmTitle", { name: workflow.name }),
        message: t("workflows.panel.triggers.confirmMessage"),
        action: t("workflows.panel.triggers.confirmAction"),
      });
      if (!confirmed) return;
    }
    pending.set(true);
    try {
      if (!setSavedWorkflowTriggers) {
        toast.error(t("workflows.panel.triggers.failed"));
        return;
      }
      await setSavedWorkflowTriggers({ directory, name: workflow.name, enabled, fingerprint: workflow.fingerprint });
      await loadSavedWorkflows?.(directory);
    } catch (error) {
      toast.error(t("workflows.panel.triggers.failed"), { description: error instanceof Error ? error.message : undefined });
    } finally {
      pending.set(false);
    }
  };

  return () => {
    const workflow = props.workflow;
    const triggers = workflow.triggers ?? [];
    const webhookTrigger = triggers.find((trigger) => "webhook" in trigger);
    const on = workflow.approval === "on";
    if (triggers.length === 0) {
      return <Text testID={props.testID} class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground" style={{ direction: direction() }}>{t("workflows.panel.savedPage.noTriggers")}</Text>;
    }
    return (
      <View testID={props.testID} class="min-w-0 gap-1">
        {dialog}
        <View class="min-w-0 flex-row items-center gap-2">
          <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-foreground">{t("workflows.panel.savedPage.selfStart")}</Text>
          <Text testID={id("state")} class="shrink-0 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            {t(on ? "workflows.panel.savedPage.on" : "workflows.panel.savedPage.off")}
          </Text>
          <TooltipView class="shrink-0" {...hint.events} tooltip={
            <TooltipContent testID={id("switch-tip")} sideOffset={6} open={hint.open()}>
              <Text>{t("workflows.panel.triggers.switch")}</Text>
            </TooltipContent>
          }>
            <Switch
              testID={id("switch")}
              size="sm"
              checked={on}
              loading={pending()}
              disabled={pending() || Boolean(workflow.error)}
              label={t("workflows.panel.triggers.switchAria", { name: workflow.name })}
              onChange={(checked) => {
                hint.dismiss();
                void toggle(checked);
              }}
            />
          </TooltipView>
        </View>
        {webhookTrigger && !workflow.error ? (
          <View testID={id("webhook-warning")}><WebhookWarning trigger={webhookTrigger} /></View>
        ) : null}
        {triggers.map((trigger, index) => <TriggerLine testID={id(`trigger-${index}`)} trigger={trigger} />)}
        {workflow.approval === "outdated" ? (
          <Text testID={id("outdated")} class="text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning" style={{ direction: direction() }}>{t("workflows.panel.triggers.outdated")}</Text>
        ) : null}
        {workflow.lastFire ? <LastFire testID={id("last-fire")} fire={workflow.lastFire} /> : null}
        {webhookTrigger && !workflow.error ? (
          <View testID={id("webhook-section")} class="mt-1 min-h-6">
            <SavedWorkflowWebhook directory={props.directory} name={workflow.name} trigger={webhookTrigger} webhook={workflow.webhook} />
          </View>
        ) : null}
      </View>
    );
  };
}
