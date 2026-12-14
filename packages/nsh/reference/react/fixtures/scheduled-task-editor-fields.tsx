import { useState } from "react";

import { FieldLabel, ScheduledTaskCheckField } from "@/components/session/ScheduledTaskEditorFields";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";

import { scheduledTaskCheckFieldStates, scheduledTaskFieldLabelStates } from "../../../src/ui/scheduled-task-editor-fields.states";
import { Tag, Tagger } from "./tag";

function tagCheckFields(root: HTMLElement) {
  for (const { id } of scheduledTaskCheckFieldStates) {
    const field = root.querySelector(`[data-testid="${id}-frame"] > div`);
    const textarea = field?.querySelector("textarea");
    const label = field?.querySelector("label");
    if (!field || !label || !textarea) continue;

    field.setAttribute("data-testid", id);
    label.parentElement?.setAttribute("data-testid", `${id}-label`);
    textarea.parentElement?.parentElement?.setAttribute("data-testid", `${id}-check`);
    textarea.setAttribute("data-testid", `${id}-check-field`);
    field.querySelector('[role="separator"]')?.setAttribute("data-testid", `${id}-check-resize`);
    field.querySelector("p")?.setAttribute("data-testid", `${id}-hint`);
    textarea.id = `${id}-input`;
    label.htmlFor = textarea.id;
  }
}

function CheckField({ initialValue }: { initialValue: string }) {
  const [value, setValue] = useState(initialValue);
  return <ScheduledTaskCheckField value={value} onChange={setValue} />;
}

function Fields() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <Tagger apply={tagCheckFields} />
      {scheduledTaskFieldLabelStates.map(({ id, width, direction, labelKey, locale, required }) => (
        <div key={id} dir={direction} lang={locale} data-testid={`${id}-frame`} style={{ width }}>
          <Tag id={id}>
            <FieldLabel required={required}>{locale === "ar" ? arabic[labelKey] : t(labelKey)}</FieldLabel>
          </Tag>
        </div>
      ))}
      {scheduledTaskCheckFieldStates.map(({ id, width, direction, value }) => (
        <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
          <CheckField initialValue={value} />
        </div>
      ))}
    </div>
  );
}

export function ScheduledTaskEditorFieldsFixture() {
  return (
    <I18nProvider>
      <Fields />
    </I18nProvider>
  );
}
