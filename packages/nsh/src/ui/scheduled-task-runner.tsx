import { computed, Image, Text, View } from "nsh";

import type { AccountDevices } from "@/components/session/scheduledTaskDevice";
import type { ScheduledTask } from "@/lib/scheduledTasksApi";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { icons } from "./icons";

export type ScheduledTaskRunnerLineProps = {
  task: ScheduledTask;
  devices: AccountDevices | null;
  otherRunner?: { id: string; name: string | null } | null;
  testID?: string;
};

export type RunHereButtonProps = ScheduledTaskRunnerLineProps & {
  disabled: boolean;
  onRunHere: () => void;
};

export function ScheduledTaskRunnerLine(props: ScheduledTaskRunnerLineProps) {
  const shown = computed(() => Boolean(props.otherRunner));
  const label = () => {
    const name = props.otherRunner?.name;
    return name
      ? t("sessions.scheduledTasks.dialog.runsOn.device", { device: name })
      : t("sessions.scheduledTasks.dialog.runsOn.unknown");
  };

  return () => shown() ? (
    <View testID={props.testID} class="min-w-0 flex-row items-center gap-1 text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
      <Image testID={props.testID && `${props.testID}-icon`} src={icons.server} accessibilityElementsHidden class="size-3 shrink-0 tint-current" />
      <Text class="min-w-0 shrink truncate antialiased">{label()}</Text>
    </View>
  ) : null;
}

export function RunHereButton(props: RunHereButtonProps) {
  const shown = computed(() => Boolean(props.otherRunner));
  const label = () => t("sessions.scheduledTasks.dialog.actions.runHere");

  return () => shown() ? (
    <Button
      testID={props.testID}
      variant="ghost"
      size="sm"
      class={`px-2 select-none antialiased ${FOCUS_FILL}`}
      accessibilityLabel={label()}
      onPress={() => props.onRunHere()}
      disabled={props.disabled}
    >
      <Icon name="server" testID={props.testID && `${props.testID}-icon`} accessibilityElementsHidden class="pointer-events-none" />
      <Text>{label()}</Text>
    </Button>
  ) : null;
}
