import { signal } from "nsh";

import { updateDesktopSettings } from "@/lib/persistence";

import { t } from "../lib/i18n";
import { SettingsStackedField } from "./settings-section";
import { Textarea } from "./textarea";

const STT_PROMPT_MAX_LENGTH = 4096;

export type TranscriptionPromptFieldProps = {
  sttPrompt?: string;
  onSttPromptChange?: (prompt: string) => void;
  testID?: string;
};

function splitsSurrogatePair(text: string, offset: number): boolean {
  const before = text.charCodeAt(offset - 1);
  const after = text.charCodeAt(offset);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

function limitPromptEdit(previous: string, next: string): string {
  if (next.length <= STT_PROMPT_MAX_LENGTH) return next;

  let start = 0;
  while (start < previous.length && previous[start] === next[start]) start++;
  if (splitsSurrogatePair(next, start)) start--;

  let end = next.length;
  let previousEnd = previous.length;
  while (previousEnd > 0 && next[end - 1] === previous[previousEnd - 1]) {
    end--;
    previousEnd--;
  }
  if (previousEnd < start) return previous;
  if (splitsSurrogatePair(next, end)) end++;

  let cut = end - (next.length - STT_PROMPT_MAX_LENGTH);
  if (cut < start) return previous;
  if (splitsSurrogatePair(next, cut)) cut--;
  return next.slice(0, cut) + next.slice(end);
}

export function TranscriptionPromptField(props: TranscriptionPromptFieldProps) {
  const draft = signal("");
  const prompt = () => props.sttPrompt ?? draft();
  const change = (next: string) => {
    const previous = prompt();
    const value = limitPromptEdit(previous, next);
    if (value === previous) return;
    draft.set(value);
    props.onSttPromptChange?.(value);
    void updateDesktopSettings({ sttPrompt: value }).catch(() => undefined);
  };

  return (
    <SettingsStackedField
      testID={props.testID ? `${props.testID}-section` : undefined}
      settingsItem="voice.stt-prompt"
      label={t("settings.voice.page.field.sttPrompt")}
      info={t("settings.voice.page.field.sttPromptHint")}
    >
      <Textarea
        testID={props.testID}
        value={prompt()}
        accessibilityLabel={t("settings.voice.page.field.sttPrompt")}
        placeholder={t("settings.voice.page.field.sttPromptPlaceholder")}
        resizeLabel={t("textarea.resizeHandleAria")}
        onChange={change}
      />
    </SettingsStackedField>
  );
}
