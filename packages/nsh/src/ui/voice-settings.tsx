import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import { Slider } from "nsh/base";
import { useConfigStore } from "@/stores/useConfigStore";
import type { ConfigStore } from "@/stores/config/types";

import { t } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { snapshot, track } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./collapsible";
import { CompatibleVoiceField, VOICE_TEXT_INPUT_CLASS } from "./compatible-voice-field";
import type { CompatibleVoiceList } from "./compatible-voice-field";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { CompatibleKeyProviderField, SttKeyProviderField } from "./key-provider-field";
import type { KeyProviderSupport } from "./key-provider-field";
import { liveProps } from "./live-props";
import { NumberInput } from "./number-input/number-input";
import { Radio } from "./radio";
import { Select } from "./select";
import {
  SettingsCheckboxRow,
  SettingsChipGroup,
  SettingsFieldRow,
  SettingsSection,
  SettingsStackedField,
  SETTINGS_HELPER_CLASS,
  SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_NUMBER_INPUT_CLASS,
  SETTINGS_OPTION_STACK_CLASS,
  SETTINGS_SELECT_ROW_TRIGGER_CLASS,
} from "./settings-section";
import { Spinner } from "./spinner";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { TranscriptCorrectionRow } from "./transcript-correction-row";
import { TranscriptionPromptField } from "./transcription-prompt-field";
import { VoiceApiKeyField } from "./voice-api-key-field";

const LOCAL_STT_MODELS = [
    {
        id: 'parakeet-tdt-0.6b-v2-int8',
        labelKey: 'settings.voice.page.stt.model.parakeetV2',
        badgeKey: 'settings.voice.page.stt.badge.bestForEnglish',
        accuracy: 5,
        speed: 5,
        size: '460 MB',
        languageHint: false,
    },
    {
        id: 'parakeet-ultra-int8',
        labelKey: 'settings.voice.page.stt.model.parakeetUltra',
        badgeKey: 'settings.voice.page.stt.badge.bestForMultilingual',
        accuracy: 5,
        speed: 4,
        size: '485 MB',
        languageHint: false,
    },
    {
        id: 'parakeet-tdt-0.6b-v3-int8',
        labelKey: 'settings.voice.page.stt.model.parakeetV3',
        badgeKey: null,
        accuracy: 4,
        speed: 4,
        size: '465 MB',
        languageHint: false,
    },
    {
        id: 'whisper-large-v3-turbo-int8',
        labelKey: 'settings.voice.page.stt.model.whisperTurbo',
        badgeKey: null,
        accuracy: 4,
        speed: 1,
        size: '1 GB',
        languageHint: true,
    },
    {
        id: 'qwen3-asr-0.6b-int8',
        labelKey: 'settings.voice.page.stt.model.qwen3Asr',
        badgeKey: null,
        accuracy: 4,
        speed: 3,
        size: '1 GB',
        languageHint: true,
    },
    {
        id: 'whisper-tiny-int8',
        labelKey: 'settings.voice.page.stt.model.whisperTiny',
        badgeKey: null,
        accuracy: 2,
        speed: 4,
        size: '115 MB',
        languageHint: true,
    },
] as const;

export interface DictationModelState {
    id: string;
    description?: string;
    installed: boolean;
    downloading: boolean;
    downloadProgress: number | null;
    downloadError: string | null;
}

const KOKORO_VOICE_OPTIONS = [
    { id: 0, label: 'Alloy (af)' },
    { id: 1, label: 'Bella (af)' },
    { id: 2, label: 'Nicole (af)' },
    { id: 3, label: 'Sarah (af)' },
    { id: 4, label: 'Sky (af)' },
    { id: 5, label: 'Adam (am)' },
    { id: 6, label: 'Michael (am)' },
    { id: 7, label: 'Emma (bf)' },
    { id: 8, label: 'Isabella (bf)' },
    { id: 9, label: 'George (bm)' },
    { id: 10, label: 'Lewis (bm)' },
];

const LOCAL_TTS_MODEL_ID = 'kokoro-en-v0_19';

const KOKORO_MULTI_LANG_MODEL_ID = 'kokoro-multi-lang-v1_1';
const KOKORO_MULTI_LANG_VOICE_OPTIONS = [
    { id: 0, label: 'Maple (af)' },
    { id: 1, label: 'Sol (af)' },
    { id: 2, label: 'Vale (bf)' },
    { id: 3, label: 'Xiaoxiao (zf)' },
    { id: 58, label: 'Yunxi (zm)' },
];

interface LocalTtsVoiceOption {
    modelId: string;
    speakerId: number;
    label: string;
}

const localTtsVoiceKey = (modelId: string, speakerId: number): string => `${modelId}:${speakerId}`;

const buildLocalTtsVoiceOptions = (models: DictationModelState[]): LocalTtsVoiceOption[] => {
    const options: LocalTtsVoiceOption[] = KOKORO_VOICE_OPTIONS.map((voice) => ({
        modelId: LOCAL_TTS_MODEL_ID,
        speakerId: voice.id,
        label: voice.label,
    }));
    for (const model of models) {
        if (model.id === LOCAL_TTS_MODEL_ID || !model.installed) continue;
        if (model.id === KOKORO_MULTI_LANG_MODEL_ID) {
            for (const voice of KOKORO_MULTI_LANG_VOICE_OPTIONS) {
                options.push({ modelId: model.id, speakerId: voice.id, label: `${voice.label} · Kokoro zh/en` });
            }
            continue;
        }
        options.push({ modelId: model.id, speakerId: 0, label: model.description ?? model.id });
    }
    return options;
};

const OPENAI_VOICE_OPTIONS = [
    { value: 'alloy', label: 'Alloy' },
    { value: 'ash', label: 'Ash' },
    { value: 'ballad', label: 'Ballad' },
    { value: 'coral', label: 'Coral' },
    { value: 'echo', label: 'Echo' },
    { value: 'fable', label: 'Fable' },
    { value: 'nova', label: 'Nova' },
    { value: 'onyx', label: 'Onyx' },
    { value: 'sage', label: 'Sage' },
    { value: 'shimmer', label: 'Shimmer' },
    { value: 'verse', label: 'Verse' },
    { value: 'marin', label: 'Marin' },
    { value: 'cedar', label: 'Cedar' },
];

type ModelStatus = {
  models: DictationModelState[];
  requestingId: string | null;
  request: (id: string, method: "POST" | "DELETE") => void;
};

type PreviewCommon = { text: string; voice: string };
export type VoicePreview =
  | ({ provider: "browser"; lang?: string; rate: number; pitch: number; volume: number } & PreviewCommon)
  | ({ provider: "say"; rate: number } & PreviewCommon)
  | ({ provider: "openai"; speed: number } & PreviewCommon)
  | ({ provider: "openai-compatible"; speed: number; baseURL: string; endpointPath?: string; model?: string; keyProvider?: string } & PreviewCommon)
  | { provider: "local"; text: string; model: string; speakerId: number; speed: number };

export type VoiceSettingsProps = {
  isMobile?: boolean;
  sttModels?: ModelStatus & { activeModelId: string | null };
  localTtsModels?: ModelStatus;
  sayStatus?: { available: boolean; voices: Array<{ name: string; locale: string }> };
  browserVoices?: Array<{ name: string; lang: string }>;
  openAiStatus?: { available: boolean; enterpriseMode: boolean };
  preview?: { playing: VoicePreview["provider"] | null; localError: string | null; play: (request: VoicePreview) => void; stop: () => void };
  voiceList?: { address: string; list: CompatibleVoiceList };
  onCompatibleAddressCommitted?: (address: string) => void;
  onSttAddressCommitted?: (address: string) => void;
  onVoiceKeySaved?: () => void;
  retryVoiceList?: () => void;
  sttKeySupport?: KeyProviderSupport;
  compatibleKeySupport?: KeyProviderSupport;
  approveSpeechServer?: (address: string) => Promise<boolean>;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const UI_LABEL = "text-[13.5px] leading-5";
const number = formatNumberToLocaleString;
const decimal = (value: number) => number(value, undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const PHONE_MODEL_TYPE = "max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

function RatingBar(props: { value: number; label: string }) {
  return (
    <Tooltip content={<Text>{`${props.label}: ${number(props.value)}/${number(5)}`}</Text>}>
      <View class="flex-row items-center gap-1.5">
        <Text class={cx(MICRO, PHONE_MODEL_TYPE, "text-muted-foreground")}>{props.label}</Text>
        <View class="h-1.5 w-8 shrink-0 overflow-hidden rounded-full bg-interactive-border" accessibilityElementsHidden>
          <View class="h-full rounded-full bg-primary-base" style={{ width: `${props.value * 20}%` }} />
        </View>
      </View>
    </Tooltip>
  );
}

function ModelDownload(props: { id: string; model?: DictationModelState; state?: ModelStatus; busy: boolean; testID?: string }) {
  return () => {
    const model = props.model;
    if (model?.installed) {
      return (
        <>
          <View role="image" accessibilityLabel={t("settings.voice.page.stt.modelInstalled")}>
            <Icon name="checkbox-circle" class="size-4 shrink-0 text-status-success" />
          </View>
          <Button testID={props.testID} variant="ghost" size="xs" class="size-6 p-0 text-muted-foreground hover:text-status-error" disabled={props.busy} accessibilityLabel={t("settings.voice.page.stt.modelDelete")} onPress={() => props.state?.request(props.id, "DELETE")}>
            <Icon name="delete-bin" class="size-4" />
          </Button>
        </>
      );
    }
    if (model?.downloading) {
      return (
        <View class="flex-row items-center gap-1.5">
          <Spinner class="size-3.5 text-muted-foreground" />
          <Text class="tabular-nums text-muted-foreground">{model.downloadProgress === null ? "" : `${number(model.downloadProgress)}%`}</Text>
        </View>
      );
    }
    return (
      <Button testID={props.testID} variant="ghost" size="xs" class="size-6 p-0" disabled={props.busy} accessibilityLabel={t("settings.voice.page.stt.modelDownload")} onPress={() => props.state?.request(props.id, "POST")}>
        <Icon name="download" class="size-4" />
      </Button>
    );
  };
}

function LocalModelPicker(props: { savedModelId: string; state?: VoiceSettingsProps["sttModels"]; onSelect: (id: string) => void; testID?: string }) {
  return () => {
    const selectedId = LOCAL_STT_MODELS.some((model) => model.id === props.savedModelId) ? props.savedModelId : props.state?.activeModelId;
    return (
      <View role="radiogroup" accessibilityLabel={t("settings.voice.page.field.model")} class="grid w-full grid-cols-1 gap-2 @3xl:grid-cols-2">
        {LOCAL_STT_MODELS.map((entry) => {
          const model = props.state?.models.find((item) => item.id === entry.id);
          const selected = selectedId === entry.id;
          const choose = () => props.onSelect(entry.id);
          const id = props.testID ? `${props.testID}-${entry.id}` : undefined;
          return (
            <View class={cx("flex-row items-start gap-2 rounded-lg px-3 py-2.5", selected ? "bg-interactive-selection text-interactive-selection-foreground" : "bg-oc-tile")}>
              <TooltipPressable testID={id} role="button" accessibilityLabel={t(entry.labelKey)} onPress={choose} class="min-w-0 flex-1 flex-row items-start gap-2 focus-visible:bg-interactive-hover">
                <View class="pt-0.5"><Radio checked={selected} onChange={choose} accessibilityLabel={t(entry.labelKey)} /></View>
                <View class="min-w-0 flex-1 gap-1">
                  <Text class={cx(UI_LABEL, PHONE_MODEL_TYPE, "truncate text-foreground")}>{t(entry.labelKey)}</Text>
                  {entry.badgeKey ? <Text class="mt-1.5 self-start rounded-full bg-status-success/15 px-2 py-px text-[10px] leading-[15px] font-medium text-status-success">{t(entry.badgeKey)}</Text> : null}
                  <View class="flex-row flex-wrap items-center gap-x-3 gap-y-1">
                    <RatingBar value={entry.accuracy} label={t("settings.voice.page.stt.meta.accuracy")} />
                    <RatingBar value={entry.speed} label={t("settings.voice.page.stt.meta.speed")} />
                    <Text class={cx(MICRO, PHONE_MODEL_TYPE, "tabular-nums text-muted-foreground")}>{entry.size}</Text>
                  </View>
                  {model?.downloadError ? <Text class={cx(META, "text-status-error")}>{model.downloadError}</Text> : null}
                </View>
              </TooltipPressable>
              <View class="h-6 shrink-0 flex-row items-center gap-1">
                <ModelDownload testID={id ? `${id}-download` : undefined} id={entry.id} model={model} state={props.state} busy={props.state?.requestingId === entry.id} />
              </View>
            </View>
          );
        })}
      </View>
    );
  };
}

function LocalTtsModelStatus(props: { state?: ModelStatus; testID?: string }) {
  const open = signal(false);
  const filter = signal("");
  return () => {
    const state = props.state;
    if (!state?.models.length) return null;
    const inline = state.models.filter((model) => model.id === LOCAL_TTS_MODEL_ID || model.installed || model.downloading || model.downloadError);
    const available = state.models.filter((model) => !inline.includes(model));
    const query = filter().trim().toLowerCase();
    const filtered = available.filter((model) => model.id.toLowerCase().includes(query) || model.description?.toLowerCase().includes(query));
    const row = (model: DictationModelState) => (
      <View class="flex-row items-center gap-2 py-1.5">
        <Text class={cx(UI_LABEL, "text-foreground")}>{model.description ?? model.id}</Text>
        <ModelDownload testID={props.testID ? `${props.testID}-${model.id}` : undefined} id={model.id} model={model} state={state} busy={state.requestingId !== null} />
        {model.downloadError ? <Text class={cx(META, "text-status-error")}>{model.downloadError}</Text> : null}
      </View>
    );
    const filterLabel = t("settings.voice.page.localTts.filterPlaceholder");
    return (
      <View>
        {inline.map(row)}
        {available.length ? (
          <Collapsible open={open()} onOpenChange={open.set}>
            <CollapsibleTrigger testID={props.testID} class="px-0 py-1 hover:bg-transparent">
              <View class="flex-row items-center gap-1.5">
                <Text class={UI_LABEL}>{t("settings.voice.page.localTts.availableToDownload")}</Text>
                <Text class={cx(MICRO, "text-muted-foreground")}>{`(${number(available.length)})`}</Text>
              </View>
              <Icon name={open() ? "arrow-down-s" : "arrow-right-s"} class="size-4 text-muted-foreground" />
            </CollapsibleTrigger>
            <CollapsibleContent class="pt-1">
              <Input testID={props.testID ? `${props.testID}-filter` : undefined} label={filterLabel} placeholder={filterLabel} value={filter()} onChange={filter.set} class={cx(VOICE_TEXT_INPUT_CLASS, "mb-1")} />
              {filtered.length ? filtered.map(row) : <Text class={cx(META, "py-1.5 text-muted-foreground")}>{t("settings.voice.page.localTts.filterNoMatch")}</Text>}
            </CollapsibleContent>
          </Collapsible>
        ) : null}
      </View>
    );
  };
}

function VoiceTextInput(props: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  commit?: (value: string) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  testID?: string;
  ltr?: boolean;
}) {
  return (
    <View class="relative w-full" style={props.ltr ? { direction: "ltr" } : undefined}>
      <Input
        testID={props.testID}
        class={VOICE_TEXT_INPUT_CLASS}
        inputClass={props.commit && props.value ? "pe-6" : undefined}
        label={props.label}
        placeholder={props.placeholder}
        value={props.value}
        onChange={props.onChange}
        onFocus={props.onFocus}
        onBlur={() => {
          props.onBlur?.();
          props.commit?.(props.value);
        }}
        onSubmit={(value) => props.commit?.(value)}
      />
      {props.commit && props.value ? (
        <Button
          testID={props.testID ? `${props.testID}-clear` : undefined}
          variant="ghost"
          size="xs"
          class="absolute end-1 top-1 size-6 text-muted-foreground hover:text-foreground"
          accessibilityLabel={t("settings.common.actions.clear")}
          onPress={() => {
            props.onChange("");
            props.commit?.("");
          }}
        >
          <Icon name="close" class="size-3.5" />
        </Button>
      ) : null}
    </View>
  );
}

function VoiceNumber(props: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  isMobile: boolean;
  format: "rate" | "pitch" | "volume";
  testID?: string;
}) {
  return () => {
    const volume = props.format === "volume";
    const min = volume ? 0 : 0.5;
    const max = volume ? 1 : 2;
    return (
      <SettingsFieldRow label={props.label}>
        {props.isMobile ? (
          <NumberInput testID={props.testID} label={props.label} mobile value={volume ? Math.round(props.value * 100) : props.value} onValueChange={(value) => props.onChange(volume ? value / 100 : value)} min={min} max={volume ? 100 : max} step={volume ? 10 : 0.1} inputClass={cx(SETTINGS_NUMBER_INPUT_CLASS, "tabular-nums")} />
        ) : (
          <View class="h-8 flex-row items-center gap-2">
            <Slider
              testID={props.testID}
              value={props.value}
              min={min}
              max={max}
              step={0.1}
              accessibilityLabel={props.label}
              class="w-40 shrink-0"
              trackClass="h-8 justify-center"
              indicatorClass="h-1.5 rounded-full bg-interactive-border"
              rangeClass="bg-transparent"
              thumbClass="size-4 rounded-full bg-primary-base focus-visible:bg-primary-hover"
              onChange={({ value }) => { if (!Array.isArray(value)) props.onChange(value); }}
            />
            <Text class={cx(UI_LABEL, "w-12 shrink-0 text-end tabular-nums text-muted-foreground")}>
              {volume ? `${number(Math.round(props.value * 100))}%` : `${decimal(props.value)}${props.format === "rate" ? "×" : ""}`}
            </Text>
          </View>
        )}
      </SettingsFieldRow>
    );
  };
}

type VoiceProvider = ConfigStore["voiceProvider"];
type VoiceChoice = { value: string; title: string };

function ProviderInfo(props: { rows: Array<{ title: string; detail: string }> }) {
  return (
    <View class="gap-1">
      {props.rows.map((row) => <Text><Text class="font-semibold">{row.title}</Text>{` ${row.detail}`}</Text>)}
    </View>
  );
}

function PreviewButton(props: { playing: boolean; disabled?: boolean; onPress: () => void; testID?: string }) {
  return (
    <Button testID={props.testID} size="sm" variant="ghost" class={SETTINGS_ICON_BUTTON_CLASS} accessibilityLabel={t("settings.voice.page.actions.preview")} disabled={props.disabled} onPress={props.onPress}>
      <Icon name={props.playing ? "stop" : "play"} class="size-3.5" />
    </Button>
  );
}

const noModels: DictationModelState[] = [];
const noBrowserVoices: NonNullable<VoiceSettingsProps["browserVoices"]> = [];
const placeholderVoice = () => t("settings.voice.page.field.selectVoicePlaceholder");

export function VoiceSettings(props: VoiceSettingsProps) {
  const initial = snapshot(useConfigStore);
  const committedCompatibleUrl = signal(initial.openaiCompatibleUrl);
  const committedSttUrl = signal(initial.sttServerUrl);
  const sttFocused = signal(false);
  const keyRevision = signal(0);
  const reloadVoices = () => {
    keyRevision.update((revision) => revision + 1);
    props.onVoiceKeySaved?.();
  };
  const commitCompatibleUrl = (address: string) => {
    if (untracked(committedCompatibleUrl) === address) return;
    committedCompatibleUrl.set(address);
    props.onCompatibleAddressCommitted?.(address);
  };
  const commitSttUrl = (address: string) => {
    if (untracked(committedSttUrl) === address) return;
    committedSttUrl.set(address);
    props.onSttAddressCommitted?.(address);
  };
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  effect(() => {
    const current = track(useConfigStore).sttServerUrl;
    if (!sttFocused()) untracked(() => commitSttUrl(current));
  });
  effect(() => {
    const refresh = snapshot(useConfigStore).refreshVoiceApiKeys;
    if (!props.openAiStatus) void refresh({ force: true });
  });
  cleanup(() => props.preview?.stop());

  const config = () => track(useConfigStore);
  const preview = () => props.preview;
  const voiceProvider = computed(() => config().voiceProvider);
  const voicePlaybackEnabled = computed(() => config().showMessageTTSButtons || config().autoReadAloudEnabled);
  const hasOpenAiKey = computed(() => config().voiceApiKeys.openai);
  const enterpriseMode = computed(() => props.openAiStatus?.enterpriseMode === true);
  const openAiAvailable = computed(() => !enterpriseMode() && (props.openAiStatus?.available === true || hasOpenAiKey()));
  const sayAvailable = computed(() => props.sayStatus?.available === true);
  const browserVoices = () => props.browserVoices ?? noBrowserVoices;
  const localVoices = computed(() => buildLocalTtsVoiceOptions(props.localTtsModels?.models ?? noModels));
  const keyServer = () => config().openaiCompatibleUrl.trim() === committedCompatibleUrl().trim() ? committedCompatibleUrl().trim() : null;
  const serverLabel = () => t("settings.voice.page.field.serverUrl");
  const modelLabel = () => t("settings.voice.page.field.model");
  const voiceLabel = () => t("settings.voice.page.field.voice");
  const providerLabel = () => t("settings.voice.page.field.provider");
  const languageLabel = () => t("settings.voice.page.field.language");
  const endpointLabel = () => t("settings.voice.page.field.endpointPath");
  const apiKeyLabel = () => t("settings.voice.page.field.apiKey");
  const localLabel = () => t("settings.voice.page.provider.local");
  const serverProviderLabel = () => t("settings.voice.page.provider.server");
  const browserLabel = () => t("settings.voice.page.provider.browser");
  const openAiLabel = () => t("settings.voice.page.provider.openai");
  const compatibleLabel = () => t("settings.voice.page.provider.custom");
  const sayLabel = () => t("settings.voice.page.provider.say");
  const language = () => (
    <SettingsStackedField label={languageLabel()} info={t("settings.voice.page.field.sttLanguageHint")} controlClass="max-w-32">
      <VoiceTextInput testID={part("language")} label={languageLabel()} placeholder="auto" value={config().sttLanguage} onChange={config().setSttLanguage} />
    </SettingsStackedField>
  );
  const previewButton = (provider: VoiceProvider, start: () => VoicePreview, disabled = false) => (
    <PreviewButton testID={part("preview")} playing={preview()?.playing === provider} disabled={disabled} onPress={() => {
      const player = preview();
      if (!player) return;
      if (player.playing === provider) player.stop();
      else player.play(start());
    }} />
  );
  const translatedLine = (voiceName: string) => t("settings.voice.page.preview.voiceLine", { voiceName });
  const selectVoice = (value: string, options: VoiceChoice[], onChange: (value: string) => void, button: JSX.Element, placeholder = placeholderVoice(), error?: string | null, selectedTitle?: string) => (
    <>
      <Select testID={part("voice")} label={voiceLabel()} placeholder={placeholder} triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS} options={options} value={value} onValueChange={onChange} renderValue={selectedTitle ? () => <Text class="truncate">{selectedTitle}</Text> : undefined} />
      {button}
      {error ? <Text class={cx(META, "text-status-error")}>{error}</Text> : null}
    </>
  );
  const voicePicker = () => {
    switch (voiceProvider()) {
      case "local": {
        const voice = localVoices().find((item) => item.modelId === config().localTtsModelId && item.speakerId === config().localTtsVoiceId);
        const value = localTtsVoiceKey(config().localTtsModelId, config().localTtsVoiceId);
        const options = localVoices().map((item) => ({ value: localTtsVoiceKey(item.modelId, item.speakerId), title: item.label }));
        return selectVoice(value, options, (next) => {
          const selected = localVoices().find((item) => localTtsVoiceKey(item.modelId, item.speakerId) === next);
          if (!selected) return;
          config().setLocalTtsModelId(selected.modelId);
          config().setLocalTtsVoiceId(selected.speakerId);
        }, previewButton("local", () => ({ provider: "local", text: translatedLine(voice?.label ?? number(config().localTtsVoiceId)), model: config().localTtsModelId, speakerId: config().localTtsVoiceId, speed: snapshot(useConfigStore).speechRate })), value, preview()?.localError);
      }
      case "openai":
        return openAiAvailable() ? selectVoice(config().openaiVoice, OPENAI_VOICE_OPTIONS.map((voice) => ({ value: voice.value, title: voice.label })), config().setOpenaiVoice,
          previewButton("openai", () => ({ provider: "openai", text: translatedLine(config().openaiVoice), voice: config().openaiVoice, speed: config().speechRate })), config().openaiVoice || placeholderVoice()) : null;
      case "say": {
        const voices = props.sayStatus?.voices ?? [];
        const unique = [...new Set(voices.map((voice) => voice.name))].sort((a, b) => a.localeCompare(b));
        return sayAvailable() && unique.length ? selectVoice(config().sayVoice, unique.map((voice) => ({ value: voice, title: voice })), config().setSayVoice,
          previewButton("say", () => ({ provider: "say", text: translatedLine(config().sayVoice), voice: config().sayVoice, rate: Math.round(100 + (config().speechRate - 0.5) * 200) }))) : null;
      }
      case "browser": {
        const voices = browserVoices().filter((item) => item.lang).sort((a, b) => Number(b.lang.startsWith("en")) - Number(a.lang.startsWith("en")) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
        const auto = t("settings.voice.page.field.auto");
        const options = [{ value: "$auto", title: auto }, ...voices.map((item) => ({ value: item.name, title: `${item.name} (${item.lang})` }))];
        const selected = browserVoices().find((item) => item.name === config().browserVoice);
        return voices.length ? selectVoice(config().browserVoice || "$auto", options, (value) => config().setBrowserVoice(value === "$auto" ? "" : value), previewButton("browser", () => ({ provider: "browser", text: translatedLine(selected?.name ?? t("settings.voice.page.preview.browserVoiceFallback")), voice: config().browserVoice, lang: selected?.lang, rate: config().speechRate, pitch: config().speechPitch, volume: config().speechVolume })), config().browserVoice || auto, null, config().browserVoice || auto) : null;
      }
      case "openai-compatible":
        return null;
    }
  };
  const providerChoices = computed(() => {
    const options: Array<{ value: VoiceProvider; label: JSX.Element }> = [
      { value: "browser", label: browserLabel() },
      { value: "local", label: localLabel() },
      { value: "openai", label: openAiLabel() },
      { value: "openai-compatible", label: compatibleLabel() },
    ];
    if (sayAvailable()) options.push({ value: "say", label: <View class="flex-row items-center gap-0.5"><Icon name="apple" class="size-3.5" /><Text>{sayLabel()}</Text></View> });
    return options;
  });
  const sttLocal = computed(() => config().sttProvider === "local");
  const sttLanguageHint = computed(() => LOCAL_STT_MODELS.find((entry) => entry.id === config().sttLocalModel)?.languageHint === true);
  const dictationEnabled = computed(() => config().dictationEnabled);
  const compatiblePreview = () => previewButton("openai-compatible", () => {
    const address = keyServer();
    if (address && props.approveSpeechServer) void props.approveSpeechServer(address).then((changed) => { if (changed) reloadVoices(); });
    return {
      provider: "openai-compatible",
      text: t("settings.voice.page.preview.customServerLine"),
      voice: config().openaiCompatibleVoice,
      model: config().openaiCompatibleTtsModel || undefined,
      speed: config().speechRate,
      baseURL: config().openaiCompatibleUrl,
      endpointPath: config().openaiCompatibleTtsEndpointPath || undefined,
      keyProvider: config().openaiCompatibleKeyProvider,
    };
  }, !config().openaiCompatibleUrl.trim());
  return (
    <View testID={props.testID}>
      <SettingsSection settingsItem="voice.speech-recognition" title={t("settings.voice.page.section.speechRecognition")} contentClass="gap-3">
        <SettingsCheckboxRow testID={part("dictation")} checked={config().dictationEnabled} onChange={config().setDictationEnabled} label={t("settings.voice.page.field.enableVoiceInput")} ariaLabel={t("settings.voice.page.field.enableVoiceInputAria")} />
        <SettingsCheckboxRow testID={part("dictation-auto-send")} settingsItem="voice.dictation-auto-send" checked={config().dictationAutoSend} onChange={config().setDictationAutoSend} label={t("settings.voice.page.field.dictationAutoSend")} ariaLabel={t("settings.voice.page.field.dictationAutoSendAria")} info={t("settings.voice.page.field.dictationAutoSendInfo")} />
        {() => dictationEnabled() ? (
          <>
            <SettingsFieldRow label={providerLabel()} info={<ProviderInfo rows={[{ title: localLabel(), detail: t("settings.voice.page.tooltip.sttLocal") }, { title: serverProviderLabel(), detail: t("settings.voice.page.tooltip.sttServer") }]} />}>
              <SettingsChipGroup testID={part("stt-provider")} value={config().sttProvider} onChange={config().setSttProvider} accessibilityLabel={providerLabel()} options={[{ value: "local", label: localLabel() }, { value: "openai-compatible", label: serverProviderLabel() }]} />
            </SettingsFieldRow>
            {() => sttLocal() ? (
              <>
                <SettingsStackedField label={modelLabel()} controlClass="max-w-none">
                  <LocalModelPicker testID={part("stt-model")} savedModelId={config().sttLocalModel} state={props.sttModels} onSelect={config().setSttLocalModel} />
                </SettingsStackedField>
                {() => sttLanguageHint() ? language() : null}
              </>
            ) : (
              <View class="gap-3">
                <SettingsStackedField label={<Text class={cx(!config().sttServerUrl.trim() && "text-status-error")}>{serverLabel()}</Text>} info={t("settings.voice.page.field.sttServerUrlHint")}>
                  <VoiceTextInput testID={part("stt-url")} label={serverLabel()} placeholder="http://localhost:8001/v1" value={config().sttServerUrl} onChange={config().setSttServerUrl} onFocus={() => sttFocused.set(true)} onBlur={() => sttFocused.set(false)} commit={commitSttUrl} ltr />
                </SettingsStackedField>
                <SettingsStackedField label={apiKeyLabel()} description={t("settings.voice.page.field.apiKeyOptional")}><VoiceApiKeyField kind="stt" /></SettingsStackedField>
                <SttKeyProviderField {...liveProps(() => props.sttKeySupport ?? {})} testID={part("stt-key-provider")} serverUrl={config().sttServerUrl} committedUrl={committedSttUrl()} />
                <SettingsStackedField label={modelLabel()}>
                  <VoiceTextInput testID={part("stt-model-name")} label={modelLabel()} placeholder="deepdml/faster-whisper-large-v3-turbo-ct2" value={config().sttModel} onChange={config().setSttModel} />
                </SettingsStackedField>
                <SettingsStackedField settingsItem="voice.stt-endpoint-path" label={endpointLabel()} info={t("settings.voice.page.field.endpointPathHint")}>
                  <VoiceTextInput testID={part("stt-endpoint")} label={endpointLabel()} placeholder="/audio/transcriptions" value={config().sttEndpointPath} onChange={config().setSttEndpointPath} ltr />
                </SettingsStackedField>
                {language()}
                <TranscriptionPromptField />
              </View>
            )}
            <TranscriptCorrectionRow />
          </>
        ) : null}
      </SettingsSection>
      <SettingsSection settingsItem="voice.playback" title={t("settings.voice.page.section.playbackAndSummary")} contentClass="gap-3">
        <SettingsCheckboxRow testID={part("read-aloud")} checked={config().showMessageTTSButtons} onChange={config().setShowMessageTTSButtons} label={t("settings.voice.page.field.messageReadAloudButton")} ariaLabel={t("settings.voice.page.field.messageReadAloudButtonAria")} />
        <SettingsCheckboxRow testID={part("auto-read-aloud")} settingsItem="voice.auto-read-aloud" checked={config().autoReadAloudEnabled} onChange={config().setAutoReadAloudEnabled} label={t("settings.voice.page.field.autoReadAloud")} ariaLabel={t("settings.voice.page.field.autoReadAloudAria")} info={t("settings.voice.page.tooltip.autoReadAloud")} />
        {() => voicePlaybackEnabled() ? (
          <>
            <SettingsFieldRow label={providerLabel()} info={<ProviderInfo rows={[
              { title: browserLabel(), detail: t("settings.voice.page.tooltip.browser") },
              { title: localLabel(), detail: t("settings.voice.page.tooltip.localTts") },
              { title: openAiLabel(), detail: t("settings.voice.page.tooltip.openai") },
              { title: compatibleLabel(), detail: t("settings.voice.page.tooltip.custom") },
              { title: sayLabel(), detail: t("settings.voice.page.tooltip.say") },
            ]} />}>
              <SettingsChipGroup testID={part("tts-provider")} value={voiceProvider()} onChange={config().setVoiceProvider} accessibilityLabel={providerLabel()} options={providerChoices()} />
            </SettingsFieldRow>
            {() => enterpriseMode() && (voiceProvider() === "openai" || voiceProvider() === "openai-compatible") ? <Text class={SETTINGS_HELPER_CLASS}>{t("settings.voice.page.enterpriseMode")}</Text> : null}
            {() => voiceProvider() === "openai" ? (
              <SettingsStackedField label={<Text class={cx(!openAiAvailable() && "text-status-error")}>{apiKeyLabel()}</Text>} description={openAiAvailable() ? (hasOpenAiKey() ? t("settings.voice.page.field.apiKeyHintProvide") : t("settings.voice.page.field.apiKeyHintUsingConfig")) : t("settings.voice.page.field.apiKeyHintRequired")}>
                <VoiceApiKeyField kind="openai" />
              </SettingsStackedField>
            ) : null}
            {() => voiceProvider() === "openai-compatible" ? (
              <View class="gap-3">
                <SettingsStackedField label={<Text class={cx(!config().openaiCompatibleUrl.trim() && "text-status-error")}>{serverLabel()}</Text>} info={t("settings.voice.page.field.serverUrlHint")}>
                  <VoiceTextInput testID={part("tts-url")} label={serverLabel()} placeholder="http://localhost:8880/v1" value={config().openaiCompatibleUrl} onChange={config().setOpenaiCompatibleUrl} commit={commitCompatibleUrl} ltr />
                </SettingsStackedField>
                <SettingsStackedField label={apiKeyLabel()} description={t("settings.voice.page.field.apiKeyOptional")}><VoiceApiKeyField kind="openaiCompatible" speechServer={keyServer()} onSaved={reloadVoices} /></SettingsStackedField>
                <CompatibleKeyProviderField {...liveProps(() => props.compatibleKeySupport ?? {})} testID={part("tts-key-provider")} serverUrl={config().openaiCompatibleUrl} committedUrl={committedCompatibleUrl()} />
                <SettingsStackedField label={modelLabel()}>
                  <VoiceTextInput testID={part("tts-model-name")} label={modelLabel()} placeholder="speaches-ai/Kokoro-82M-v1.0-ONNX" value={config().openaiCompatibleTtsModel} onChange={config().setOpenaiCompatibleTtsModel} />
                </SettingsStackedField>
                <SettingsStackedField settingsItem="voice.tts-endpoint-path" label={endpointLabel()} info={t("settings.voice.page.field.endpointPathHint")}>
                  <VoiceTextInput testID={part("tts-endpoint")} label={endpointLabel()} placeholder="/audio/speech" value={config().openaiCompatibleTtsEndpointPath} onChange={config().setOpenaiCompatibleTtsEndpointPath} ltr />
                </SettingsStackedField>
                <CompatibleVoiceField testID={part("compatible-voice")} committedUrl={committedCompatibleUrl()} keyRevision={keyRevision()} voiceList={props.voiceList?.address === keyServer() ? props.voiceList.list : undefined} retryVoiceList={props.retryVoiceList}>{compatiblePreview()}</CompatibleVoiceField>
              </View>
            ) : null}
            {() => voiceProvider() === "local" ? <LocalTtsModelStatus testID={part("tts-models")} state={props.localTtsModels} /> : null}
            <View>
              {() => voiceProvider() !== "openai-compatible" ? <SettingsFieldRow label={voiceLabel()}>{voicePicker}</SettingsFieldRow> : null}
              <VoiceNumber testID={part("speech-rate")} label={t("settings.voice.page.field.speechRate")} value={config().speechRate} onChange={config().setSpeechRate} isMobile={props.isMobile === true} format="rate" />
              <VoiceNumber testID={part("speech-pitch")} label={t("settings.voice.page.field.speechPitch")} value={config().speechPitch} onChange={config().setSpeechPitch} isMobile={props.isMobile === true} format="pitch" />
              <VoiceNumber testID={part("speech-volume")} label={t("settings.voice.page.field.speechVolume")} value={config().speechVolume} onChange={config().setSpeechVolume} isMobile={props.isMobile === true} format="volume" />
              <SettingsFieldRow label={t("settings.voice.page.field.ttsInputMode")}>
                <SettingsChipGroup testID={part("input-mode")} value={config().ttsInputMode} onChange={config().setTtsInputMode} accessibilityLabel={t("settings.voice.page.field.ttsInputMode")} options={[
                  { value: "sanitized", label: t("settings.voice.page.field.ttsInputModeSanitized") },
                  { value: "raw", label: t("settings.voice.page.field.ttsInputModeRaw") },
                  { value: "summarized", label: t("settings.voice.page.field.ttsInputModeSummarized") },
                ]} />
              </SettingsFieldRow>
            </View>
            {() => voiceProvider() !== "browser" ? (
              <View class={SETTINGS_OPTION_STACK_CLASS}>
                {voiceProvider() === "local" || voiceProvider() === "say" ? (
                  <SettingsCheckboxRow testID={part("follow-language")} checked={config().ttsFollowTextLanguage} onChange={config().setTtsFollowTextLanguage} label={t("settings.voice.page.field.followTextLanguage")} ariaLabel={t("settings.voice.page.field.followTextLanguageAria")} info={t("settings.voice.page.field.followTextLanguageInfo")} />
                ) : (
                  <SettingsCheckboxRow testID={part("chunked")} checked={config().ttsChunkedMode} onChange={config().setTtsChunkedMode} label={t("settings.voice.page.field.ttsChunkedMode")} ariaLabel={t("settings.voice.page.field.ttsChunkedModeAria")} info={t("settings.voice.page.tooltip.ttsChunked")} />
                )}
              </View>
            ) : null}
          </>
        ) : null}
      </SettingsSection>
    </View>
  );
}
