import { effect, signal } from "nsh";

import { t } from "../lib/i18n";
import { Textarea } from "./textarea";

export function promptFieldHeight(open: () => boolean) {
  const height = signal<number | null>(null);
  effect(() => {
    if (!open()) height.set(null);
  });
  return height;
}

export type ScheduledTaskPromptFieldProps = {
  testID?: string;
  value: string;
  onChange: (value: string) => void;
  height: ReturnType<typeof promptFieldHeight>;
};

export function ScheduledTaskPromptField(props: ScheduledTaskPromptFieldProps) {
  return (
    <Textarea
      testID={props.testID}
      value={props.value}
      onChange={props.onChange}
      accessibilityLabel={t("sessions.scheduledTasks.editor.prompt.label")}
      placeholder={t("sessions.scheduledTasks.editor.prompt.placeholder")}
      fieldHeight={154}
      fieldMinHeight={120}
      resizedHeight={props.height()}
      onResizeHeightChange={(height) => props.height.set(height)}
      class="text-[12.5px] leading-[18px] max-h-[300px]"
    />
  );
}
