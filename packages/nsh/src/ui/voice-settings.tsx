import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { holosPreview, installedVoiceOptions, previews } from "@/components/sections/openchamber/installedVoiceOptions";
import type { VoiceOption } from "@/components/sections/openchamber/installedVoiceOptions";
import { useVoiceTab } from "@/components/sections/openchamber/voiceSettingsTabs";
import { VOICE_PROVIDER_LABEL_KEYS } from "@/lib/voice/providerLabel";
import type { ConfigStore } from "@/stores/config/types";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { locale, t } from "../lib/i18n";
import { select, snapshot, track } from "../state/bind";
import { cx } from "./class-names";
import { CompatibleVoiceField } from "./compatible-voice-field";
import { Icon } from "./icon";
import { CompatibleKeyProviderField, SttKeyProviderField } from "./key-provider-field";
import { LanguageVoices, shortVoiceLabel } from "./language-voices";
import { liveProps } from "./live-props";
import { LocalSttFields } from "./local-stt-fields";
import { LongVoicePicker } from "./long-voice-picker";
import { OpenCodeModelField, OpenCodeVoiceField } from "./open-code-voice-fields";
import { Select } from "./select";
import { settingsAnchor } from "./settings-anchors";
import {
  SettingsCheckboxRow,
  SettingsChipGroup,
  SettingsFieldRow,
  SettingsGroupTitle,
  SettingsStackedField,
  SETTINGS_DESCRIPTION_CLASS,
  SETTINGS_HELPER_CLASS,
  SETTINGS_SECTION_TITLE_CLASS,
  SETTINGS_SELECT_ROW_TRIGGER_CLASS,
} from "./settings-section";
import { Switch } from "./switch";
import { TranscriptCorrectionRow } from "./transcript-correction-row";
import { TranscriptionPromptField } from "./transcription-prompt-field";
import { VoiceApiKeyField } from "./voice-api-key-field";
import { PreviewButton, SpeechControls, VoiceCard, VoiceTextInput, VoiceToggle, VOICE_META_CLASS, VOICE_TRIGGER_CLASS } from "./voice-controls";
import { VoiceModelList } from "./voice-model-list";
import type { DictationModelState, OpenCodeVoiceCatalog, VoicePreview, VoiceSettingsProps } from "./voice-types";

export type { VoicePreview, VoiceSettingsProps } from "./voice-types";

const LOCAL_TTS_MODEL_ID = "kokoro-v1_0";

const OPENAI_VOICE_OPTIONS = [
    { value: "alloy", label: "Alloy" },
    { value: "ash", label: "Ash" },
    { value: "ballad", label: "Ballad" },
    { value: "coral", label: "Coral" },
    { value: "echo", label: "Echo" },
    { value: "fable", label: "Fable" },
    { value: "nova", label: "Nova" },
    { value: "onyx", label: "Onyx" },
    { value: "sage", label: "Sage" },
    { value: "shimmer", label: "Shimmer" },
    { value: "verse", label: "Verse" },
    { value: "marin", label: "Marin" },
    { value: "cedar", label: "Cedar" },
];

type VoiceProvider = ConfigStore["voiceProvider"];
type VoiceChoice = { value: string; title: string };

const LOADING: OpenCodeVoiceCatalog = { status: "loading" };
const noModels: DictationModelState[] = [];
const noBrowserVoices: NonNullable<VoiceSettingsProps["browserVoices"]> = [];
const noSayVoices: NonNullable<VoiceSettingsProps["sayStatus"]>["voices"] = [];

function ProviderInfo(props: { rows: Array<{ title: string; detail: string }> }) {
  return (
    <View class="gap-1">
      {props.rows.map((row) => <Text><Text class="font-semibold">{row.title}</Text>{` ${row.detail}`}</Text>)}
    </View>
  );
}

function Section(props: { settingsItem: string; class?: string; children: JSX.Element }) {
  const anchor = settingsAnchor(() => props.settingsItem);
  return <View ref={anchor.ref} class={cx(props.class, anchor.highlightClass())}>{props.children}</View>;
}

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
  untracked(() => void initial.refreshVoiceApiKeys({ force: true }));
  cleanup(() => props.preview?.stop());

  const config = liveProps(() => track(useConfigStore));
  const tab = select(useVoiceTab, (state) => state.tab);
  const setTab = useVoiceTab.getState().setTab;
  const mobileSurface = select(useUIStore, (state) => state.isMobile);
  const isMobile = () => props.isMobile ?? mobileSurface();
  const voiceProvider = computed(() => config.voiceProvider);
  const sttProvider = computed(() => config.sttProvider);
  const hasOpenAiKey = computed(() => config.voiceApiKeys.openai);
  const enterpriseMode = computed(() => props.openAiStatus?.enterpriseMode === true);
  const openAiAvailable = computed(() => !enterpriseMode() && (props.openAiStatus?.available === true || hasOpenAiKey()));
  const sayAvailable = computed(() => props.sayStatus?.available === true);
  const sayVoices = () => props.sayStatus?.voices ?? noSayVoices;
  const sayNames = computed(() => [...new Set(sayVoices().map((voice) => voice.name))].sort((a, b) => a.localeCompare(b)));
  const openCode = () => props.openCodeModels ?? LOADING;
  const openCodeHidden = computed(() => openCode().status === "unsupported" || openCode().status === "loading");
  const speechModels = () => props.speechModels?.models ?? noModels;
  const localVoices = computed(() => speechModels()
    .filter((model) => model.id === LOCAL_TTS_MODEL_ID || model.installed)
    .flatMap((model) => installedVoiceOptions(model, locale())));
  const localVoice = computed(() => localVoices().find((voice) => voice.modelId === config.localTtsModelId && voice.speakerId === config.localTtsVoiceId));
  const keyServer = () => config.openaiCompatibleUrl.trim() === committedCompatibleUrl().trim() ? committedCompatibleUrl().trim() : null;

  const serverLabel = () => t("settings.voice.page.field.serverUrl");
  const modelLabel = () => t("settings.voice.page.field.model");
  const voiceLabel = () => t("settings.voice.page.field.voice");
  const providerLabel = () => t("settings.voice.page.field.provider");
  const languageLabel = () => t("settings.voice.page.field.language");
  const endpointLabel = () => t("settings.voice.page.field.endpointPath");
  const apiKeyLabel = () => t("settings.voice.page.field.apiKey");
  const assistantLabel = () => t("settings.voice.page.assistant");
  const placeholderVoice = () => t("settings.voice.page.field.selectVoicePlaceholder");
  const translatedLine = (voiceName: string) => t("settings.voice.page.preview.voiceLine", { voiceName });
  const providerName = (provider: VoiceProvider) => t(VOICE_PROVIDER_LABEL_KEYS[provider]);
  const inputProviderName = (provider: ConfigStore["sttProvider"]) => provider === "openai-compatible"
    ? t("settings.voice.page.provider.server") : providerName(provider);

  const isPlaying = (provider: VoiceProvider, language = "") => props.preview?.playing?.provider === provider && props.preview.playing.language === language;
  const toggle = (request: VoicePreview) => {
    if (isPlaying(request.provider, "language" in request ? request.language : "")) props.preview?.stop();
    else props.preview?.play(request);
  };
  const playLocal = (voice: VoiceOption | undefined = localVoice(), language = "") => {
    const { localTtsModelId, localTtsVoiceId, speechRate, speechPitch, speechVolume } = snapshot(useConfigStore);
    const model = voice?.modelId ?? localTtsModelId;
    const speakerId = voice?.speakerId ?? localTtsVoiceId;
    const text = model === "holos-uk-v1" ? holosPreview(speakerId)
      : previews.get(language) ?? voice?.sample ?? translatedLine(voice?.label.split(" · ")[0] ?? String(speakerId));
    toggle({ provider: "local", text, model, speakerId, speed: speechRate, pitch: speechPitch, volume: speechVolume, language });
  };
  const playSay = (voice = config.sayVoice, language = "") => toggle({
    provider: "say", text: previews.get(language) ?? translatedLine(voice), voice, rate: Math.round(100 + (config.speechRate - 0.5) * 200), language,
  });
  const playBrowser = () => {
    const voice = (props.browserVoices ?? noBrowserVoices).find((item) => item.name === config.browserVoice);
    toggle({
      provider: "browser", text: translatedLine(voice?.name ?? t("settings.voice.page.preview.browserVoiceFallback")), voice: config.browserVoice,
      lang: voice?.lang, rate: config.speechRate, pitch: config.speechPitch, volume: config.speechVolume,
    });
  };
  const playCompatible = () => {
    const address = keyServer();
    if (!isPlaying("openai-compatible") && address && props.approveSpeechServer) {
      void props.approveSpeechServer(address).then((changed) => { if (changed) reloadVoices(); });
    }
    toggle({
      provider: "openai-compatible",
      text: t("settings.voice.page.preview.customServerLine"),
      voice: config.openaiCompatibleVoice,
      model: config.openaiCompatibleTtsModel || undefined,
      speed: config.speechRate,
      baseURL: config.openaiCompatibleUrl,
      endpointPath: config.openaiCompatibleTtsEndpointPath || undefined,
      keyProvider: config.openaiCompatibleKeyProvider,
    });
  };
  const playOpenCode = () => toggle({
    provider: "opencode", text: t("settings.voice.opencode.previewLine"), model: config.opencodeTtsModel,
    voice: config.opencodeTtsVoice || undefined, playbackRate: config.speechRate,
  });
  const openCodeReady = () => {
    const catalog = openCode();
    return catalog.status === "ready" && catalog.speech.some((model) => model.id === config.opencodeTtsModel);
  };
  const previewButton = (provider: VoiceProvider, play: () => void, disabled = () => false) => (
    <PreviewButton testID={part("preview")} class={provider === "openai-compatible" || provider === "opencode" ? undefined : "size-7 shrink-0 text-primary-text hover:text-primary-text"}
      playing={isPlaying(provider)} disabled={disabled() || !props.preview} onPress={play} />
  );
  const selectVoice = (value: () => string, options: () => VoiceChoice[], onChange: (value: string) => void, title: () => string) => (
    <Select testID={part("voice")} label={voiceLabel()} placeholder={title()} triggerClass={cx(SETTINGS_SELECT_ROW_TRIGGER_CLASS, VOICE_TRIGGER_CLASS)} options={options()} value={value()} onValueChange={onChange}
      renderValue={() => <Text class={cx("min-w-0 shrink truncate", value() && "text-foreground")}>{title()}</Text>} />
  );
  const voiceRow = (picker: JSX.Element, button: JSX.Element) => <View class="min-w-0 flex-row items-center gap-1.5">{picker}{button}</View>;

  const autoLabel = () => t("settings.voice.page.field.auto");
  const browserChoices = computed((): VoiceChoice[] => [{ value: "$auto", title: autoLabel() }, ...(props.browserVoices ?? noBrowserVoices).filter((item) => item.lang)
    .sort((a, b) => Number(b.lang.startsWith("en")) - Number(a.lang.startsWith("en")) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name))
    .map((item) => ({ value: item.name, title: `${item.name} (${item.lang})` }))]);
  const hasSayVoices = computed(() => sayAvailable() && sayNames().length > 0);

  const voiceField = () => {
    switch (voiceProvider()) {
      case "local": return voiceRow(
        <LongVoicePicker
          testID={part("voice")}
          triggerClass={VOICE_TRIGGER_CLASS}
          voices={localVoices().map((voice) => voice.label)}
          triggerLabel={localVoice() ? shortVoiceLabel(localVoice()?.label ?? "") : undefined}
          value={localVoice()?.label ?? placeholderVoice()}
          onPick={(label) => {
            const voice = localVoices().find((option) => option.label === label);
            if (!voice) return;
            config.setLocalTtsModelId(voice.modelId);
            config.setLocalTtsVoiceId(voice.speakerId);
          }}
        />, previewButton("local", () => playLocal()));
      case "openai": return openAiAvailable() ? voiceRow(
        selectVoice(() => config.openaiVoice, () => OPENAI_VOICE_OPTIONS.map((voice) => ({ value: voice.value, title: voice.label })), (voice) => config.setOpenaiVoice(voice),
          () => OPENAI_VOICE_OPTIONS.find((voice) => voice.value === config.openaiVoice)?.label ?? (config.openaiVoice || placeholderVoice())),
        previewButton("openai", () => toggle({ provider: "openai", text: translatedLine(config.openaiVoice), voice: config.openaiVoice, speed: config.speechRate }))) : null;
      case "say": return hasSayVoices() ? voiceRow(
        selectVoice(() => config.sayVoice, () => sayNames().map((voice) => ({ value: voice, title: voice })), (voice) => config.setSayVoice(voice), () => config.sayVoice || placeholderVoice()),
        previewButton("say", () => playSay())) : null;
      case "browser": return voiceRow(
        selectVoice(() => config.browserVoice || "$auto", browserChoices, (value) => config.setBrowserVoice(value === "$auto" ? "" : value), () => config.browserVoice || autoLabel()),
        previewButton("browser", playBrowser));
      case "opencode": return (
        <OpenCodeVoiceField testID={part("opencode-voice")} catalog={openCode()} error={props.preview?.openCodeError ?? null}>
          {previewButton("opencode", playOpenCode, () => !openCodeReady())}
        </OpenCodeVoiceField>
      );
      case "openai-compatible": return (
        <CompatibleVoiceField testID={part("compatible-voice")} committedUrl={committedCompatibleUrl()} keyRevision={keyRevision()} voiceList={props.voiceList?.address === keyServer() ? props.voiceList?.list : undefined} retryVoiceList={props.retryVoiceList}>
          {previewButton("openai-compatible", playCompatible, () => !config.openaiCompatibleUrl.trim())}
        </CompatibleVoiceField>
      );
    }
  };

  const languageField = () => (
    <SettingsStackedField label={languageLabel()} info={t("settings.voice.page.field.sttLanguageHint")} controlClass="max-w-32">
      <VoiceTextInput testID={part("language")} label={languageLabel()} placeholder="auto" value={config.sttLanguage} onChange={config.setSttLanguage} />
    </SettingsStackedField>
  );
  const promptField = () => <TranscriptionPromptField testID={part("prompt")} sttPrompt={props.sttPrompt} onSttPromptChange={props.onSttPromptChange} />;

  const overview = () => (
    <View class="gap-6">
      <Section settingsItem="voice.conversation" class="gap-1.5">
        {isMobile() ? null : <Text role="header" accessibilityLevel={2} class={SETTINGS_SECTION_TITLE_CLASS}>{t("settings.page.voice.title")}</Text>}
        <Text class={SETTINGS_DESCRIPTION_CLASS}>{t("settings.voice.page.conversationHint", { mode: t("voice.chat.mode") })}</Text>
      </Section>
      <View class="grid min-w-0 grid-cols-1 gap-3 @2xl:grid-cols-2">
        <VoiceCard
          testID={part("input")}
          icon="mic"
          settingsItem="voice.input"
          provider={inputProviderName(sttProvider())}
          open={() => setTab("recognition")}
          title={t("settings.openchamber.keyboardShortcuts.action.toggle_dictation.label")}
          action={<Switch testID={part("dictation")} size="sm" checked={config.dictationEnabled} onChange={config.setDictationEnabled} label={t("settings.voice.page.field.enableVoiceInputAria")} />}
        >
          {() => sttProvider() === "local" ? <LocalSttFields testID={part("stt-model")} catalog={props.speechModels} compact /> : (
            <View
              testID={part("stt-open")}
              role="button"
              onPress={() => setTab("recognition")}
              class="h-7 max-[1025px]:pointer-coarse:h-9 max-w-full flex-row items-center justify-between gap-1.5 self-start rounded-md bg-btn-outline-bg px-2 inset-ring-[0.5px] inset-ring-foreground/16 hover:bg-interactive-hover focus-visible:bg-interactive-hover"
            >
              <Text class="min-w-0 shrink truncate text-[13.5px] leading-5 font-medium text-foreground">{(sttProvider() === "opencode" ? config.sttOpencodeModel : config.sttModel) || inputProviderName(sttProvider())}</Text>
              <Icon name="arrow-right-s" class="size-4 rtl:rotate-180" />
            </View>
          )}
          <View>
            <VoiceToggle testID={part("dictation-auto-send")} settingsItem="voice.dictation-auto-send" checked={config.dictationAutoSend} onChange={config.setDictationAutoSend} label={t("settings.voice.page.field.dictationAutoSend")} info={t("settings.voice.page.field.dictationAutoSendInfo")} />
            <TranscriptCorrectionRow testID={part("correction")} smallModel={props.smallModel} ensureSmallModel={props.ensureSmallModel} />
          </View>
        </VoiceCard>
        <VoiceCard testID={part("output")} icon="volume-up" settingsItem="voice.preferences" title={assistantLabel()} provider={providerName(voiceProvider())} open={() => setTab("speech")}>
          {voiceField}
          {voiceProvider() === "local" && props.preview?.localError ? <Text class={cx(VOICE_META_CLASS, "text-status-error")}>{props.preview.localError}</Text> : null}
          <SpeechControls testID={part("speech")} controls={[
            { id: "rate", label: t("settings.voice.page.field.speechRate"), value: () => config.speechRate, setValue: config.setSpeechRate, suffix: "×" },
            { id: "pitch", label: t("settings.voice.page.field.speechPitch"), value: () => config.speechPitch, setValue: config.setSpeechPitch },
            { id: "volume", label: t("settings.voice.page.field.speechVolume"), value: () => config.speechVolume, setValue: config.setSpeechVolume, volume: true },
          ]} />
        </VoiceCard>
      </View>
      {() => {
        const provider = voiceProvider();
        if (provider !== "local" && provider !== "say") return null;
        return (
          <Section settingsItem="voice.languages" class="gap-2">
            <SettingsGroupTitle as="h2">{t("settings.voice.page.byLanguage")}</SettingsGroupTitle>
            <VoiceToggle testID={part("follow-language")} checked={config.ttsFollowTextLanguage} onChange={config.setTtsFollowTextLanguage} label={t("settings.voice.page.field.followTextLanguage")} info={t("settings.voice.page.field.followTextLanguageInfo")} />
            {config.ttsFollowTextLanguage ? (
              <LanguageVoices testID={part("languages")} provider={provider} models={speechModels()} voices={localVoices()} sayVoices={sayVoices()}
                playing={props.preview?.playing?.provider === provider ? props.preview.playing.language : null} previewLocal={playLocal} previewSay={playSay} />
            ) : null}
          </Section>
        );
      }}
      <Section settingsItem="voice.playback">
        <SettingsGroupTitle as="h2" class="mb-2">{t("settings.voice.page.messages")}</SettingsGroupTitle>
        <VoiceToggle testID={part("read-aloud")} checked={config.showMessageTTSButtons} onChange={config.setShowMessageTTSButtons} label={t("settings.voice.page.showButton")} />
        <VoiceToggle testID={part("auto-read-aloud")} settingsItem="voice.auto-read-aloud" checked={config.autoReadAloudEnabled} onChange={config.setAutoReadAloudEnabled} label={t("settings.voice.page.field.autoReadAloud")} info={t("settings.voice.page.tooltip.autoReadAloud")} />
      </Section>
    </View>
  );

  const sttChoices = computed(() => {
    const options: Array<{ value: ConfigStore["sttProvider"]; label: string }> = [
      { value: "local", label: inputProviderName("local") },
      { value: "openai-compatible", label: inputProviderName("openai-compatible") },
    ];
    if (!openCodeHidden() || sttProvider() === "opencode") options.push({ value: "opencode", label: inputProviderName("opencode") });
    return options;
  });
  const recognition = () => (
    <Section settingsItem="voice.speech-recognition" class="gap-5">
      <SettingsFieldRow label={providerLabel()} info={<ProviderInfo rows={[
        { title: inputProviderName("local"), detail: t("settings.voice.page.tooltip.sttLocal") },
        { title: inputProviderName("openai-compatible"), detail: t("settings.voice.page.tooltip.sttServer") },
        { title: inputProviderName("opencode"), detail: t("settings.voice.opencode.sttTooltip") },
      ]} />}>
        <SettingsChipGroup testID={part("stt-provider")} value={sttProvider()} onChange={config.setSttProvider} accessibilityLabel={providerLabel()} options={sttChoices()} />
      </SettingsFieldRow>
      {() => {
        switch (sttProvider()) {
          case "local": return <LocalSttFields testID={part("stt-models")} catalog={props.speechModels} languageField={languageField} />;
          case "opencode": return (
            <View class="gap-3">
              <OpenCodeModelField testID={part("stt-opencode-model")} catalog={openCode()} kind="transcription" value={config.sttOpencodeModel} onSelect={(model) => config.setSttOpencodeModel(model.id)} onRetry={() => props.reloadOpenCodeModels?.()} />
              {languageField()}
              {promptField()}
            </View>
          );
          case "openai-compatible": return (
            <View class="gap-3">
              <SettingsStackedField label={<Text class={cx(!config.sttServerUrl.trim() && "text-status-error")}>{serverLabel()}</Text>} info={t("settings.voice.page.field.sttServerUrlHint")}>
                <VoiceTextInput testID={part("stt-url")} label={serverLabel()} placeholder="http://localhost:8001/v1" value={config.sttServerUrl} onChange={config.setSttServerUrl} onFocus={() => sttFocused.set(true)} onBlur={() => sttFocused.set(false)} commit={commitSttUrl} ltr />
              </SettingsStackedField>
              <SettingsStackedField label={apiKeyLabel()} description={t("settings.voice.page.field.apiKeyOptional")}><VoiceApiKeyField kind="stt" /></SettingsStackedField>
              <SttKeyProviderField {...liveProps(() => props.sttKeySupport ?? {})} testID={part("stt-key-provider")} serverUrl={config.sttServerUrl} committedUrl={committedSttUrl()} />
              <SettingsStackedField label={modelLabel()}>
                <VoiceTextInput testID={part("stt-model-name")} label={modelLabel()} placeholder="deepdml/faster-whisper-large-v3-turbo-ct2" value={config.sttModel} onChange={config.setSttModel} />
              </SettingsStackedField>
              <SettingsStackedField settingsItem="voice.stt-endpoint-path" label={endpointLabel()} info={t("settings.voice.page.field.endpointPathHint")}>
                <VoiceTextInput testID={part("stt-endpoint")} label={endpointLabel()} placeholder="/audio/transcriptions" value={config.sttEndpointPath} onChange={config.setSttEndpointPath} ltr />
              </SettingsStackedField>
              {languageField()}
              {promptField()}
            </View>
          );
        }
      }}
    </Section>
  );

  const voiceChoices = computed(() => {
    const plain = (value: VoiceProvider) => ({ value, label: providerName(value) });
    const options: Array<{ value: VoiceProvider; label: JSX.Element }> = [plain("browser"), plain("local"), plain("openai"), plain("openai-compatible")];
    if (!openCodeHidden() || voiceProvider() === "opencode") options.push(plain("opencode"));
    if (sayAvailable()) options.push({ value: "say", label: <View class="-mx-0.5 flex-row items-center gap-2"><Icon name="apple" class="size-4" /><Text>{providerName("say")}</Text></View> });
    return options;
  });
  const providerFields = () => {
    switch (voiceProvider()) {
      case "openai": return (
        <SettingsStackedField label={<Text class={cx(!openAiAvailable() && "text-status-error")}>{apiKeyLabel()}</Text>} description={openAiAvailable() ? (hasOpenAiKey() ? t("settings.voice.page.field.apiKeyHintProvide") : t("settings.voice.page.field.apiKeyHintUsingConfig")) : t("settings.voice.page.field.apiKeyHintRequired")}>
          <VoiceApiKeyField kind="openai" />
        </SettingsStackedField>
      );
      case "openai-compatible": return (
        <View class="gap-3">
          <SettingsStackedField label={<Text class={cx(!config.openaiCompatibleUrl.trim() && "text-status-error")}>{serverLabel()}</Text>} info={t("settings.voice.page.field.serverUrlHint")}>
            <VoiceTextInput testID={part("tts-url")} label={serverLabel()} placeholder="http://localhost:8880/v1" value={config.openaiCompatibleUrl} onChange={config.setOpenaiCompatibleUrl} commit={commitCompatibleUrl} ltr />
          </SettingsStackedField>
          <SettingsStackedField label={apiKeyLabel()} description={t("settings.voice.page.field.apiKeyOptional")}><VoiceApiKeyField kind="openaiCompatible" speechServer={keyServer()} onSaved={reloadVoices} /></SettingsStackedField>
          <CompatibleKeyProviderField {...liveProps(() => props.compatibleKeySupport ?? {})} testID={part("tts-key-provider")} serverUrl={config.openaiCompatibleUrl} committedUrl={committedCompatibleUrl()} />
          <SettingsStackedField label={modelLabel()}>
            <VoiceTextInput testID={part("tts-model-name")} label={modelLabel()} placeholder="speaches-ai/Kokoro-82M-v1.0-ONNX" value={config.openaiCompatibleTtsModel} onChange={config.setOpenaiCompatibleTtsModel} />
          </SettingsStackedField>
          <SettingsStackedField settingsItem="voice.tts-endpoint-path" label={endpointLabel()} info={t("settings.voice.page.field.endpointPathHint")}>
            <VoiceTextInput testID={part("tts-endpoint")} label={endpointLabel()} placeholder="/audio/speech" value={config.openaiCompatibleTtsEndpointPath} onChange={config.setOpenaiCompatibleTtsEndpointPath} ltr />
          </SettingsStackedField>
        </View>
      );
      case "opencode": return (
        <OpenCodeModelField testID={part("tts-opencode-model")} catalog={openCode()} kind="speech" value={config.opencodeTtsModel} onRetry={() => props.reloadOpenCodeModels?.()} onSelect={(model) => {
          props.preview?.clearOpenCodeError();
          config.setOpencodeTtsModel(model.id, model.voices[0] ?? "");
        }} />
      );
      case "local": return <VoiceModelList testID={part("tts-models")} models={speechModels()} request={(id, method, accepted) => props.speechModels?.request(id, method, accepted)} requestingId={props.speechModels?.requestingId ?? null} />;
      default: return null;
    }
  };
  const remote = () => voiceProvider() === "openai" || voiceProvider() === "openai-compatible";
  const speech = () => (
    <Section settingsItem="voice.tts-provider" class="gap-5">
      <SettingsFieldRow label={providerLabel()} info={<ProviderInfo rows={[
        { title: providerName("browser"), detail: t("settings.voice.page.tooltip.browser") },
        { title: providerName("local"), detail: t("settings.voice.page.tooltip.localTts") },
        { title: providerName("openai"), detail: t("settings.voice.page.tooltip.openai") },
        { title: providerName("openai-compatible"), detail: t("settings.voice.page.tooltip.custom") },
        { title: providerName("opencode"), detail: t("settings.voice.opencode.ttsTooltip") },
        { title: providerName("say"), detail: t("settings.voice.page.tooltip.say") },
      ]} />}>
        <SettingsChipGroup testID={part("tts-provider")} value={voiceProvider()} onChange={config.setVoiceProvider} accessibilityLabel={providerLabel()} options={voiceChoices()} />
      </SettingsFieldRow>
      {() => enterpriseMode() && remote() ? <Text class={SETTINGS_HELPER_CLASS}>{t("settings.voice.page.enterpriseMode")}</Text> : null}
      {providerFields}
      {() => voiceProvider() === "openai-compatible" || voiceProvider() === "opencode" ? voiceField()
        : <SettingsFieldRow label={voiceLabel()}>{voiceField}</SettingsFieldRow>}
      <SettingsFieldRow label={t("settings.voice.page.field.ttsInputMode")}>
        <SettingsChipGroup testID={part("input-mode")} value={config.ttsInputMode} onChange={config.setTtsInputMode} accessibilityLabel={t("settings.voice.page.field.ttsInputMode")} options={[
          { value: "sanitized", label: t("settings.voice.page.field.ttsInputModeSanitized") },
          { value: "raw", label: t("settings.voice.page.field.ttsInputModeRaw") },
          { value: "summarized", label: t("settings.voice.page.field.ttsInputModeSummarized") },
        ]} />
      </SettingsFieldRow>
      {() => remote() || voiceProvider() === "opencode" ? (
        <SettingsCheckboxRow testID={part("chunked")} checked={config.ttsChunkedMode} onChange={config.setTtsChunkedMode} label={t("settings.voice.page.field.ttsChunkedMode")} ariaLabel={t("settings.voice.page.field.ttsChunkedModeAria")} info={t("settings.voice.page.tooltip.ttsChunked")} />
      ) : null}
    </Section>
  );

  const breadcrumb = () => isMobile() ? null : (
    <View class="mb-6 flex-row flex-wrap items-center gap-2">
      <View testID={part("back")} role="button" onPress={() => setTab("voice")} class="group flex-row items-center gap-1 text-muted-foreground hover:text-foreground focus-visible:bg-interactive-hover">
        <Icon name="arrow-left" class="size-4 rtl:rotate-180" />
        <Text class="text-[13.5px] leading-5">{t("settings.page.voice.title")}</Text>
      </View>
      <Text class="text-muted-foreground">/</Text>
      <Text role="header" accessibilityLevel={2} class={SETTINGS_SECTION_TITLE_CLASS}>{tab() === "recognition" ? t("settings.voice.page.section.speechRecognition") : assistantLabel()}</Text>
    </View>
  );
  return (
    <View testID={props.testID} class="@container">
      {() => {
        switch (tab()) {
          case "voice": return overview();
          case "recognition": return <>{breadcrumb}{recognition()}</>;
          case "speech": return <>{breadcrumb}{speech()}</>;
        }
      }}
    </View>
  );
}
