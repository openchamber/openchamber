import { computed, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import type { OpenCodeVoiceModel } from "@/hooks/useOpenCodeVoiceModels";
import { useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { SettingsInlineLink } from "./jev-access-note";
import { Select } from "./select";
import { SettingsStackedField, SETTINGS_HELPER_CLASS, SETTINGS_SELECT_ROW_TRIGGER_CLASS } from "./settings-section";
import { VoiceTextInput, VOICE_META_CLASS, VOICE_TRIGGER_CLASS } from "./voice-controls";
import type { OpenCodeVoiceCatalog } from "./voice-types";

const CUSTOM_VOICE_ITEM = "custom";
const VOICE_ITEM_PREFIX = "voice:";
const noModels: OpenCodeVoiceModel[] = [];

export function OpenCodeModelField(props: {
  catalog: OpenCodeVoiceCatalog;
  kind: "speech" | "transcription";
  value: string;
  onSelect: (model: OpenCodeVoiceModel) => void;
  onRetry: () => void;
  testID?: string;
}) {
  const models = computed(() => props.catalog.status === "ready" ? props.catalog[props.kind] : noModels);
  const selected = computed(() => models().find((model) => model.id === props.value));
  const missing = () => props.value !== "" && props.catalog.status === "ready" && !selected();
  const label = () => t("settings.voice.page.field.model");
  const unavailable = () => t("settings.openchamber.tools.imageModel.unavailable", { model: props.value });
  const note = (): JSX.Element | undefined => {
    switch (props.catalog.status) {
      case "enterprise": return t("settings.voice.opencode.enterprise");
      case "unsupported": return t("settings.voice.opencode.unsupported");
      case "external": return t("settings.voice.opencode.external");
      case "failed": return (
        <View class="flex-row items-start gap-2">
          <Text class={cx(SETTINGS_HELPER_CLASS, "min-w-0 shrink")}>{t("settings.openchamber.tools.imageModel.loadFailed")}</Text>
          <SettingsInlineLink testID={props.testID ? `${props.testID}-retry` : undefined} onClick={props.onRetry}>{t("settings.voice.page.voiceList.retry")}</SettingsInlineLink>
        </View>
      );
      case "ready": return models().length === 0
        ? t(props.kind === "speech" ? "settings.voice.opencode.noSpeechModels" : "settings.voice.opencode.noTranscriptionModels")
        : undefined;
      case "loading": return undefined;
    }
  };
  const options = () => [
    ...(missing() ? [{ value: props.value, title: unavailable(), disabled: true }] : []),
    ...models().map((model) => ({ value: model.id, title: model.name, rowText: `${model.name}  ${model.provider}` })),
  ];
  return (
    <SettingsStackedField settingsItem={props.kind === "speech" ? "voice.opencode-speech-model" : "voice.opencode-transcription-model"} label={label()} description={note()} descriptionPlacement="after">
      <Select
        testID={props.testID}
        label={label()}
        value={props.value}
        placeholder={props.value || t("settings.openchamber.tools.imageModel.placeholder")}
        disabled={models().length === 0}
        triggerClass={cx(SETTINGS_SELECT_ROW_TRIGGER_CLASS, VOICE_TRIGGER_CLASS)}
        options={options()}
        renderValue={() => <Text class="min-w-0 shrink truncate">{missing() ? unavailable() : selected()?.name || props.value || t("settings.openchamber.tools.imageModel.placeholder")}</Text>}
        renderOption={(option) => {
          const provider = models().find((model) => model.id === option.value)?.provider;
          return (
            <View class="min-w-0 shrink flex-row items-center">
              <Text class="shrink truncate">{option.title}</Text>
              {provider ? <Text class={cx(VOICE_META_CLASS, "ms-2 shrink truncate text-muted-foreground")}>{provider}</Text> : null}
            </View>
          );
        }}
        onValueChange={(id) => {
          const model = models().find((candidate) => candidate.id === id);
          if (model) props.onSelect(model);
        }}
      />
    </SettingsStackedField>
  );
}

export function OpenCodeVoiceField(props: { catalog: OpenCodeVoiceCatalog; error: string | null; children?: JSX.Element; testID?: string }) {
  const model = select(useConfigStore, (state) => state.opencodeTtsModel);
  const voice = select(useConfigStore, (state) => state.opencodeTtsVoice);
  const setVoice = (next: string) => useConfigStore.getState().setOpencodeTtsVoice(next);
  const customFor = signal<string | null>(null);
  const voices = computed(() => props.catalog.status === "ready" ? props.catalog.speech.find((entry) => entry.id === model())?.voices ?? [] : []);
  const listed = computed(() => voices().length > 0);
  const typed = computed(() => !listed() || customFor() === model() || !voices().includes(voice()));
  const label = () => t("settings.voice.page.field.voice");
  const custom = () => t("settings.voice.page.field.voiceCustom");
  return (
    <SettingsStackedField
      label={label()}
      info={t("settings.voice.opencode.voiceInfo")}
      description={props.error ? <Text role="alert" class={cx(VOICE_META_CLASS, "break-words text-status-error")}>{props.error}</Text> : undefined}
      descriptionPlacement="after"
    >
      {() => listed() ? (
        <Select
          testID={props.testID ? `${props.testID}-select` : undefined}
          label={label()}
          value={typed() ? CUSTOM_VOICE_ITEM : `${VOICE_ITEM_PREFIX}${voice()}`}
          triggerClass={cx(SETTINGS_SELECT_ROW_TRIGGER_CLASS, VOICE_TRIGGER_CLASS, "shrink-0")}
          options={[...voices().map((id) => ({ value: `${VOICE_ITEM_PREFIX}${id}`, title: id })), { value: CUSTOM_VOICE_ITEM, title: custom(), separated: true }]}
          onValueChange={(item) => {
            if (item === CUSTOM_VOICE_ITEM) {
              customFor.set(model());
              return;
            }
            customFor.set(null);
            setVoice(item.slice(VOICE_ITEM_PREFIX.length));
          }}
        />
      ) : null}
      {() => typed() ? (
        <VoiceTextInput
          testID={props.testID ? `${props.testID}-input` : undefined}
          label={t(listed() ? "settings.voice.page.field.voiceCustomInput" : "settings.voice.page.field.voice")}
          placeholder={t("settings.voice.opencode.defaultVoice")}
          value={voice()}
          onChange={(next) => {
            customFor.set(model());
            setVoice(next);
          }}
          ltr
        />
      ) : null}
      {props.children}
    </SettingsStackedField>
  );
}
