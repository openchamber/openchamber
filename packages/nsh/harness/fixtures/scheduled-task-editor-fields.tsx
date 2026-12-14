import { host, platform, signal, View } from "nsh";

import arabic from "../../src/lib/i18n/catalogs/ar.json";
import { t } from "../../src/lib/i18n";
import { FieldLabel, ScheduledTaskCheckField } from "../../src/ui/scheduled-task-editor-fields";
import { scheduledTaskCheckFieldStates, scheduledTaskFieldLabelStates } from "../../src/ui/scheduled-task-editor-fields.states";
import { probe } from "../probe";

export function ScheduledTaskEditorFieldsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {scheduledTaskFieldLabelStates.map(({ id, width, direction, labelKey, locale, required }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <FieldLabel testID={id} required={required}>{locale === "ar" ? arabic[labelKey] : t(labelKey)}</FieldLabel>
        </View>
      ))}
      {scheduledTaskCheckFieldStates.map(({ id, width, direction, value: initialValue }) => {
        const value = signal(initialValue);
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <ScheduledTaskCheckField
              testID={id}
              value={value()}
              onChange={(next) => {
                value.set(next);
                probe(`${id}:onChange:${JSON.stringify(next)}`)();
              }}
            />
          </View>
        );
      })}
    </View>
  );
}
