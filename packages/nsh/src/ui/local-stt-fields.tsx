import { computed, Text, View } from "nsh";
import type { JSX } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Select } from "./select";
import { VOICE_TRIGGER_CLASS } from "./voice-controls";
import { VoiceModelList } from "./voice-model-list";
import type { VoiceModel } from "./voice-model-list";
import type { LocalSpeechModels } from "./voice-types";

const LOCAL_STT_MODELS = [
  { id: "parakeet-tdt-0.6b-v2-int8", labelKey: "settings.voice.page.stt.model.parakeetV2", badgeKey: "settings.voice.page.stt.badge.bestForEnglish", accuracy: 5, speed: 5, size: "460 MB", languageHint: false },
  { id: "parakeet-ultra-int8", labelKey: "settings.voice.page.stt.model.parakeetUltra", badgeKey: "settings.voice.page.stt.badge.bestForMultilingual", accuracy: 5, speed: 4, size: "485 MB", languageHint: false },
  { id: "parakeet-uk-v3-int8", labelKey: "settings.voice.page.stt.model.parakeetUkV3", badgeKey: null, accuracy: 4, speed: 4, size: "671 MB", languageHint: false },
  { id: "parakeet-tdt-0.6b-v3-int8", labelKey: "settings.voice.page.stt.model.parakeetV3", badgeKey: null, accuracy: 4, speed: 4, size: "465 MB", languageHint: false },
  { id: "whisper-large-v3-turbo-int8", labelKey: "settings.voice.page.stt.model.whisperTurbo", badgeKey: null, accuracy: 4, speed: 1, size: "1 GB", languageHint: true },
  { id: "qwen3-asr-0.6b-int8", labelKey: "settings.voice.page.stt.model.qwen3Asr", badgeKey: null, accuracy: 4, speed: 3, size: "1 GB", languageHint: true },
  { id: "whisper-tiny-int8", labelKey: "settings.voice.page.stt.model.whisperTiny", badgeKey: null, accuracy: 2, speed: 4, size: "115 MB", languageHint: true },
] as const;

const EUROPEAN = "bg hr cs da nl en et fi fr de el hu it lv lt mt pl pt ro sk sl es sv ru uk";
const WHISPER = "en zh de es ru ko fr ja pt tr pl ca nl ar sv it id hi fi vi he uk el ms cs ro da hu ta no th ur hr bg lt la mi ml cy sk te fa lv bn sr az sl kn et mk br eu is hy ne mn bs kk sq sw gl mr pa si km sn yo so af oc ka be tg sd gu am yi lo uz fo ht ps tk nn mt sa lb my bo tl mg as tt haw ln ha ba jw su";
const QWEN = "zh en yue ar de fr es pt id it ko ru th vi ja tr hi ms nl sv da fi pl cs fil fa el ro hu mk";

function recognitionLanguages(id: string) {
  if (id.startsWith("whisper")) return WHISPER.split(" ");
  if (id.startsWith("qwen")) return QWEN.split(" ");
  if (id === "parakeet-uk-v3-int8") return ["uk", "en"];
  if (id.endsWith("v2-int8")) return ["en"];
  return EUROPEAN.split(" ");
}

export function LocalSttFields(props: { catalog?: LocalSpeechModels; languageField?: () => JSX.Element; compact?: boolean; testID?: string }) {
  const saved = select(useConfigStore, (state) => state.sttLocalModel);
  const choose = (id: string) => useConfigStore.getState().setSttLocalModel(id);
  const selected = computed(() => LOCAL_STT_MODELS.find((model) => model.id === saved())
    ?? LOCAL_STT_MODELS.find((model) => model.id === props.catalog?.activeModel) ?? LOCAL_STT_MODELS[1]);
  const models = computed((): Array<VoiceModel & { description: string }> => LOCAL_STT_MODELS.map((entry) => ({
    installed: false,
    downloading: false,
    downloadError: null,
    downloadProgress: null,
    ...props.catalog?.recognition.find((model) => model.id === entry.id),
    id: entry.id,
    accuracy: entry.accuracy,
    speed: entry.speed,
    size: entry.size,
    description: t(entry.labelKey),
    languages: recognitionLanguages(entry.id),
    recommendation: entry.badgeKey ? t(entry.badgeKey) : undefined,
  })));
  const languageHint = computed(() => selected().languageHint);
  if (props.compact) return (
    <View class="min-w-0 items-start">
      <Select
        testID={props.testID}
        label={t("settings.voice.page.recognition")}
        value={selected().id}
        onValueChange={choose}
        options={models().filter((model) => model.installed || model.id === selected().id).map((model) => ({ value: model.id, title: model.description }))}
        triggerClass={`${VOICE_TRIGGER_CLASS} w-fit`}
        renderValue={(option) => <Text class="min-w-0 shrink truncate">{option?.title}</Text>}
      />
    </View>
  );
  return (
    <>
      <VoiceModelList testID={props.testID} models={models()} selected={selected().id} onSelect={choose} request={(id, method, accepted) => props.catalog?.request(id, method, accepted)} requestingId={props.catalog?.requestingId ?? null} />
      {() => languageHint() ? props.languageField?.() : null}
    </>
  );
}
