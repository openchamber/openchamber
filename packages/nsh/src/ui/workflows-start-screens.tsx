import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { NewWorkflowPreset, NewWorkflowStart } from "@/lib/workflows/newWorkflow";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";

export type { NewWorkflowPreset };

export type WorkflowsEmptyStateProps = {
  onNew: (preset: NewWorkflowPreset | null) => void;
  testID?: string;
};

export type WorkflowsEnableStateProps = {
  allowedByPolicy?: boolean;
  updateDesktopSettings?: (changes: { agentWorkflowToolEnabled: true }) => Promise<{ ok: boolean }>;
  setAgentWorkflowToolEnabled?: (enabled: boolean) => void;
  testID?: string;
};

type Example = {
  id: "review" | "triage" | "pr";
  icon: IconName;
  start: NewWorkflowStart;
};

const EXAMPLES: readonly Example[] = [
  { id: "review", icon: "git-pull-request", start: "manual" },
  { id: "triage", icon: "calendar-schedule", start: "schedule" },
  { id: "pr", icon: "github", start: "event" },
];

function StartScreen(props: { testID?: string; children?: JSX.Element }) {
  return (
    <ScrollableOverlay testID={props.testID} outerClass="h-full min-h-0" contentClass="items-center px-4 py-8" disableHorizontal>
      <View class="w-full max-w-md flex-col gap-4">{props.children}</View>
    </ScrollableOverlay>
  );
}

function Intro(props: { testID?: string; title: string; body: string }) {
  return (
    <View class="flex-col items-center gap-2 text-center">
      <Icon name="flow-chart" class="size-7 text-muted-foreground" />
      <Text testID={props.testID && `${props.testID}-title`} role="header" accessibilityLevel={2} class="text-[13.5px] leading-[20px] font-medium text-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{props.title}</Text>
      <Text testID={props.testID && `${props.testID}-body`} class="max-w-sm text-[12.5px] leading-[18px] text-muted-foreground max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]">{props.body}</Text>
    </View>
  );
}

function StartButton(props: { testID?: string; label: string; icon: IconName; disabled?: boolean; onPress: () => void }) {
  return (
    <View class="flex-row justify-center">
      <Button testID={props.testID} accessibilityLabel={props.label} disabled={props.disabled} onPress={props.onPress} class={`px-2.5 ${FOCUS_FILL}`}>
        <Icon name={props.icon} />
        <Text>{props.label}</Text>
      </Button>
    </View>
  );
}

export function WorkflowsEmptyState(props: WorkflowsEmptyStateProps) {
  return (
    <StartScreen testID={props.testID}>
      <Intro testID={props.testID} title={t("workflows.panel.empty.title")} body={t("workflows.panel.empty.body")} />
      <StartButton
        testID={props.testID && `${props.testID}-new`}
        label={t("workflows.panel.empty.new")}
        icon="add"
        onPress={() => props.onNew(null)}
      />
      <View class="mt-4 flex-col gap-1">
        <Text testID={props.testID && `${props.testID}-examples`} role="header" accessibilityLevel={3} class="px-1 text-[12.5px] leading-[18px] text-muted-foreground">
          {t("workflows.panel.empty.examples")}
        </Text>
        {EXAMPLES.map(({ id, icon, start }) => {
          const title = () => t(`workflows.panel.example.${id}.title`);
          const hint = () => t(`workflows.panel.example.${id}.hint`);
          return (
            <View
              testID={props.testID && `${props.testID}-${id}`}
              role="button"
              accessibilityLabel={`${title()} ${hint()}`}
              onPress={() => props.onNew({
                task: t(`workflows.panel.example.${id}.task`),
                start,
                when: id === "review" ? "" : t(`workflows.panel.example.${id}.when`),
              })}
              class={`min-w-0 flex-col gap-0.5 rounded-[9px] bg-oc-tile hover:bg-oc-tile-hover px-3 py-2 text-start ${FOCUS_FILL}`}
            >
              <View class="min-w-0 flex-row items-center gap-2">
                <Icon name={icon} class="size-3.5 text-muted-foreground" />
                <Text testID={props.testID && `${props.testID}-${id}-title`} class="min-w-0 shrink truncate text-[12.5px] leading-[18px] text-foreground">{title()}</Text>
              </View>
              <Text testID={props.testID && `${props.testID}-${id}-hint`} class="text-[12px] leading-[17px] text-muted-foreground">{hint()}</Text>
            </View>
          );
        })}
      </View>
    </StartScreen>
  );
}

export function WorkflowsEnableState(props: WorkflowsEnableStateProps) {
  const busy = signal(false);
  const allowed = () => props.allowedByPolicy !== false;
  const enable = async () => {
    if (busy() || !allowed()) return;
    const title = t("workflows.panel.enable.failed");
    busy.set(true);
    try {
      const saved = await props.updateDesktopSettings?.({ agentWorkflowToolEnabled: true });
      if (saved?.ok) props.setAgentWorkflowToolEnabled?.(true);
      else toast.error(title);
    } catch (error) {
      toast.error(title, { description: error instanceof Error ? error.message : undefined });
    } finally {
      busy.set(false);
    }
  };
  return (
    <StartScreen testID={props.testID}>
      <Intro
        testID={props.testID}
        title={t("workflows.panel.enable.title")}
        body={t(allowed() ? "workflows.panel.enable.body" : "workflows.panel.enable.managed")}
      />
      {allowed() ? (
        <StartButton
          testID={props.testID && `${props.testID}-enable`}
          label={t("workflows.panel.enable.action")}
          icon="flow-chart"
          disabled={busy()}
          onPress={() => void enable()}
        />
      ) : null}
    </StartScreen>
  );
}
