import { computed, signal, Text } from "nsh";

import { previews } from "@/components/sections/openchamber/installedVoiceOptions";
import type { VoiceOption } from "@/components/sections/openchamber/installedVoiceOptions";
import { saveLanguageVoice, useLanguageVoices } from "@/lib/voice/languageVoices";

import { locale, t } from "../lib/i18n";
import { DisplayNames } from "../lib/i18n/intl";
import { select } from "../state/bind";
import { Button } from "./button";
import { Icon } from "./icon";
import { LongVoicePicker } from "./long-voice-picker";
import { SettingsFieldRow, SETTINGS_HELPER_CLASS, SETTINGS_ICON_BUTTON_CLASS } from "./settings-section";
import { PreviewButton, VOICE_TRIGGER_CLASS } from "./voice-controls";
import type { DictationModelState, SayVoice } from "./voice-types";

type Choice = { label: string; option?: VoiceOption };

export type LanguageVoicesProps = {
  provider: "local" | "say";
  models: DictationModelState[];
  voices: VoiceOption[];
  sayVoices: SayVoice[];
  previewLocal: (voice: VoiceOption, language: string) => void;
  previewSay: (voice: string, language: string) => void;
  playing: string | null;
  testID?: string;
};

export const shortVoiceLabel = (label: string) => label.split(" · ").slice(0, 2).join(" · ");

export function LanguageVoices(props: LanguageVoicesProps) {
  const adding = signal<string | null>(null);
  const preferences = select(useLanguageVoices, (state) => state);
  const display = computed(() => new DisplayNames([locale()], { type: "language" }));
  const name = (code: string) => display().of(code) ?? code;
  const byName = (left: string, right: string) => name(left).localeCompare(name(right), locale());
  const saved = computed(() => preferences()[props.provider].map((entry) => entry.language));
  const languagesOf = computed(() => new Map(props.models.map((model) => [model.id, model.languages])));
  const choices = (code: string): Choice[] => props.provider === "local"
    ? props.voices.filter((voice) => voice.language ? voice.language === code : languagesOf().get(voice.modelId)?.includes(code)).map((option) => ({ label: option.label, option }))
    : props.sayVoices.filter((voice) => voice.locale.toLowerCase().split(/[-_]/)[0] === code).map((voice) => ({ label: voice.name }));
  const chosen = (code: string): Choice | undefined => {
    if (props.provider === "say") {
      const preference = preferences().say.find((entry) => entry.language === code);
      return choices(code).find(({ label }) => label === preference?.voice);
    }
    const preference = preferences().local.find((entry) => entry.language === code);
    return choices(code).find(({ option }) => option && option.modelId === preference?.model && option.speakerId === preference.speakerId);
  };
  const available = computed(() => [...previews.keys()].filter((code) => choices(code).length > 0 && !saved().includes(code)).sort(byName));
  const pending = computed(() => {
    const code = adding();
    return code && available().includes(code) ? code : null;
  });
  const rows = computed(() => {
    const code = pending();
    return (code ? [...saved(), code] : saved()).toSorted(byName);
  });
  const canAdd = computed(() => available().length > 0 && !pending());
  const hasRows = computed(() => rows().length > 0);
  const part = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;
  return (
    <>
      <Each of={rows()} key={(code) => code}>{(code) => {
        const options = computed(() => choices(code()));
        const current = computed(() => chosen(code()));
        const hasOptions = computed(() => options().length > 0);
        const hasVoice = computed(() => current() !== undefined);
        const preview = () => {
          const voice = current();
          if (voice?.option) props.previewLocal(voice.option, code());
          else if (voice) props.previewSay(voice.label, code());
        };
        return (
          <SettingsFieldRow testID={part(code())} label={name(code())}>
            {hasOptions() ? (
              <LongVoicePicker
                triggerClass={VOICE_TRIGGER_CLASS}
                testID={part(`${code()}-voice`)}
                voices={options().map((voice) => voice.label)}
                accessibilityLabel={name(code())}
                value={current()?.label ?? t("settings.voice.page.field.selectVoicePlaceholder")}
                triggerLabel={current() ? shortVoiceLabel(current()?.label ?? "") : undefined}
                onPick={(label) => {
                  const voice = options().find((choice) => choice.label === label);
                  if (voice) saveLanguageVoice(props.provider, code(), voice.option ?? voice.label);
                  adding.set(null);
                }}
              />
            ) : <Text class={SETTINGS_HELPER_CLASS}>{t("settings.voice.page.stt.modelNotInstalled")}</Text>}
            {hasVoice() ? (
              <PreviewButton testID={part(`${code()}-preview`)} label={`${t("settings.voice.page.actions.preview")}: ${name(code())}`} playing={props.playing === code()} onPress={preview} />
            ) : null}
            <Button
              testID={part(`${code()}-remove`)}
              variant="ghost"
              size="sm"
              class={SETTINGS_ICON_BUTTON_CLASS}
              accessibilityLabel={`${t("settings.sourceControl.actions.remove")}: ${name(code())}`}
              onPress={() => {
                saveLanguageVoice(props.provider, code());
                adding.set(null);
              }}
            >
              <Icon name="close" class="size-4" />
            </Button>
          </SettingsFieldRow>
        );
      }}</Each>
      {hasRows() ? (
        <SettingsFieldRow label={t("settings.voice.page.otherLanguages")}>
          <Text class={SETTINGS_HELPER_CLASS}>{t("settings.providers.page.custom.discovery.automatic")}</Text>
        </SettingsFieldRow>
      ) : null}
      {canAdd() ? (
        <LongVoicePicker
          triggerClass={VOICE_TRIGGER_CLASS}
          testID={part("add")}
          languagePicker
          voices={available().map(name)}
          value={t("settings.voice.page.addLanguage")}
          accessibilityLabel={t("settings.voice.page.addLanguage")}
          onPick={(label) => adding.set(available().find((code) => name(code) === label) ?? null)}
        />
      ) : null}
    </>
  );
}
