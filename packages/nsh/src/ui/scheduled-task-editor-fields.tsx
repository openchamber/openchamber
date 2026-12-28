import { Text, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../lib/i18n";
import { Textarea } from "./textarea";

export type FieldLabelProps = {
  htmlFor?: string;
  required?: boolean;
  children: JSX.Element;
  testID?: string;
};

export type ScheduledTaskCheckFieldProps = {
  value: string;
  onChange: (value: string) => void;
  testID?: string;
};

const CHECK_COMMAND_EXAMPLE = "gh issue list --label bug --state open --json number | jq -e 'length > 0'";
const CHECK_MAX_LENGTH = 4000;
const CHECK_LABEL = "sessions.scheduledTasks.editor.check.label";

export function FieldLabel(props: FieldLabelProps) {
  return (
    <View testID={props.testID} class="flex-row items-center gap-1.5">
      <Text class="shrink text-start text-[12.5px] leading-[18px] font-medium text-foreground">
        {props.children}
        {props.required && <Text class="ps-0.5 text-destructive">*</Text>}
      </Text>
    </View>
  );
}

function limitEdit(previous: string, next: string) {
  if (next.length <= CHECK_MAX_LENGTH || next.length < previous.length) return next;
  if (previous !== "") return previous;
  const before = next.charCodeAt(CHECK_MAX_LENGTH - 1);
  const after = next.charCodeAt(CHECK_MAX_LENGTH);
  const split = before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
  return next.slice(0, split ? CHECK_MAX_LENGTH - 1 : CHECK_MAX_LENGTH);
}

export function ScheduledTaskCheckField(props: ScheduledTaskCheckFieldProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  return (
    <View testID={props.testID} class="flex-col gap-1">
      <FieldLabel testID={part("label")} htmlFor="sched-check">{t(CHECK_LABEL)}</FieldLabel>
      <Textarea
        testID={part("check")}
        value={props.value}
        onChange={(edited) => {
          const next = limitEdit(props.value, edited);
          if (next !== props.value) props.onChange(next);
        }}
        placeholder={CHECK_COMMAND_EXAMPLE}
        accessibilityLabel={t(CHECK_LABEL)}
        resizeLabel={t("textarea.resizeHandleAria")}
        class="h-[3.25rem] min-h-[52px] max-h-[160px] font-mono text-[12.5px] leading-[18px]"
      />
      <Text testID={part("hint")} class="text-start text-[12.5px] leading-[18px] text-muted-foreground">
        {t("sessions.scheduledTasks.editor.check.hint")}
      </Text>
    </View>
  );
}
