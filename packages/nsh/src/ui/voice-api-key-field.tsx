import { batch, signal, View } from "nsh";
import type { InputRef } from "nsh";
import { Button, Input } from "nsh/base";

import type { VoiceApiKeyKind } from "@/lib/voiceKeysApi";
import { useConfigStore } from "@/stores/useConfigStore";

import { onFieldLeave } from "../host/focus";
import { t } from "../lib/i18n";
import { select, snapshot } from "../state/bind";
import { VOICE_TEXT_INPUT_CLASS } from "./compatible-voice-field";
import { FOCUS_FILL } from "./focus";
import { FieldEdges } from "./input/input";
import { Icon } from "./icon";
import { SETTINGS_CONTROL_CLUSTER_CLASS } from "./settings-section";
import { toast } from "./toast";

export type VoiceApiKeyFieldProps = {
  kind: VoiceApiKeyKind;
  speechServer?: string | null;
  onSaved?: () => void;
  testID?: string;
};

export function VoiceApiKeyField(props: VoiceApiKeyFieldProps) {
  const saved = select(useConfigStore, (state) => state.voiceApiKeys[props.kind]);
  const draft = signal("");
  const isSaving = signal(false);
  let input: InputRef | undefined;

  const save = async (value: string | null) => {
    if (isSaving()) return;
    const { kind, speechServer, onSaved } = props;
    const failureMessage = t("settings.voice.page.toast.apiKeySaveFailed");
    isSaving.set(true);
    const ok = await snapshot(useConfigStore).setVoiceApiKey(kind, value, speechServer);
    batch(() => {
      isSaving.set(false);
      if (ok) draft.set("");
    });
    if (ok) onSaved?.();
    else toast.error(failureMessage);
  };

  const commitDraft = () => {
    const value = draft().trim();
    if (value) void save(value);
  };
  const visit = onFieldLeave(commitDraft);

  return (
    <View testID={props.testID} class={`group relative ${SETTINGS_CONTROL_CLUSTER_CLASS}`}>
      <Input
        ref={(node) => { input = node; }}
        testID={props.testID ? `${props.testID}-input` : undefined}
        role="textbox"
        accessibilityLabel={t("settings.voice.page.field.apiKey")}
        accessibilityState={{ disabled: isSaving() }}
        masked
        disabled={isSaving()}
        readonly={isSaving()}
        value={draft()}
        autoCapitalize="none"
        autoCorrect={false}
        submitBehavior="submit"
        placeholder={saved() ? t("settings.voice.page.field.apiKeySavedPlaceholder") : "sk-..."}
        onChange={({ value }) => draft.set(value)}
        onFocus={visit.onFocus}
        onBlur={visit.onBlur}
        onSubmit={() => {
          if (draft().trim()) input?.blur();
        }}
        class={`${VOICE_TEXT_INPUT_CLASS} rounded-[7px] bg-field-bg px-3 text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] placeholder:text-muted-foreground shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]`}
      />
      <FieldEdges radius={7} />
      <If when={saved() && !draft()}>
        <Button
          testID={props.testID ? `${props.testID}-remove` : undefined}
          disabled={isSaving()}
          accessibilityLabel={t("settings.voice.page.field.apiKeyRemove")}
          class={`absolute inset-e-2 top-[9px] size-3.5 text-muted-foreground hover:text-foreground ${FOCUS_FILL}`}
          onPress={() => void save(null)}
        >
          <Icon name="close" class="size-3.5" />
        </Button>
      </If>
    </View>
  );
}
