import { computed, signal, Text, View } from "nsh";
import type { Accessor } from "nsh";

import { openUrl } from "../host/open-url";
import { locale, t } from "../lib/i18n";
import { DisplayNames, formatNumberToLocaleString } from "../lib/i18n/intl";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import { Radio } from "./radio";
import { SettingsCheckboxRow, SettingsGroupTitle, SETTINGS_HELPER_CLASS, SETTINGS_ICON_BUTTON_CLASS } from "./settings-section";
import { Spinner } from "./spinner";
import { VoiceTextInput, VOICE_META_CLASS } from "./voice-controls";
import type { DictationModelState, LocalSpeechModels } from "./voice-types";

export type VoiceModel = DictationModelState & { accuracy?: number; speed?: number; size?: string; recommendation?: string };

type Actions = Pick<LocalSpeechModels, "request" | "requestingId"> & {
  selected?: string;
  onSelect?: (id: string) => void;
  testID?: string;
};
type ModelRow = { model: VoiceModel; languages: string[] };

const LICENSED_MODEL = "supertonic-3";
const LICENSE_URL = "https://huggingface.co/supertone/supertonic-3/blob/3cadd1ee6394adea1bd021217a0e650ede09a323/LICENSE";
const RECOMMENDED = new Set(["kokoro-v1_0", "holos-uk-v1"]);

function modelName(model: VoiceModel) {
  switch (model.id) {
    case "kokoro-en-v0_19": return "Kokoro 0.19";
    case "kokoro-multi-lang-v1_1": return "Kokoro 1.1";
    case "holos-uk-v1": return "HolosTTS";
    default: return model.description ?? model.id;
  }
}

function VoiceModelRow(props: Actions & { row: Accessor<ModelRow> }) {
  const expanded = signal(false);
  const confirming = signal(false);
  const accepted = signal(false);
  const model = () => props.row().model;
  const languages = () => props.row().languages;
  const name = () => modelName(model());
  const shortName = () => name().replace(/\s*[(（][^()（）]+[)）]$/, "");
  const part = (suffix: string) => props.testID ? `${props.testID}-${model().id}${suffix}` : undefined;
  const size = () => {
    const { size: written, downloadBytes } = model();
    return written ?? (downloadBytes ? formatNumberToLocaleString(downloadBytes / 1e6, undefined, { style: "unit", unit: "megabyte", maximumFractionDigits: 0 }) : null);
  };
  const recommendation = () => model().recommendation ?? (RECOMMENDED.has(model().id) ? t("settings.providers.connect.recommended") : null);
  const languageSummary = () => {
    const known = languages();
    if (known.length === 1 && props.onSelect) return null;
    if (known.length <= 2) return known.join(", ");
    return props.onSelect ? null : `${t("settings.voice.page.languages")} (${formatNumberToLocaleString(known.length)})`;
  };
  const summary = () => [recommendation(), languageSummary()].filter(Boolean).join(" · ");
  const hasDetails = () => Boolean(model().accuracy || languages().length > 2);
  const downloading = computed(() => model().downloading);
  const detailed = computed(hasDetails);
  const consent = computed(() => model().id === LICENSED_MODEL && confirming() && !model().installed && !model().downloading);
  const actionLabel = () => t(model().installed ? "settings.voice.page.stt.modelDelete" : "settings.voice.page.stt.modelDownload");
  const act = () => {
    const { id, installed } = model();
    if (!installed && id === LICENSED_MODEL && !confirming()) {
      confirming.set(true);
      return;
    }
    props.request(id, installed ? "DELETE" : "POST", consent() && accepted());
    confirming.set(false);
    accepted.set(false);
  };
  return (
    <View>
      <View class="flex-row items-center gap-2">
        {props.onSelect ? <Radio testID={part("")} checked={props.selected === model().id} onChange={() => props.onSelect?.(model().id)} accessibilityLabel={name()} /> : null}
        <View
          testID={part("-row")}
          role={hasDetails() ? "button" : undefined}
          accessibilityLabel={hasDetails() ? name() : undefined}
          accessibilityState={hasDetails() ? { expanded: expanded() } : undefined}
          onPress={hasDetails() ? () => expanded.update((open) => !open) : undefined}
          class="min-h-8 min-w-0 flex-1 flex-row items-center gap-2 focus-visible:bg-interactive-hover"
        >
          {detailed()
            ? <Icon name={expanded() ? "arrow-down-s" : "arrow-right-s"} class={cx("size-3.5 shrink-0 text-muted-foreground", !expanded() && "rtl:rotate-180")} />
            : <View class="size-3.5 shrink-0" />}
          <Text class="min-w-0 shrink truncate text-[13.5px] leading-5 text-foreground @xl:hidden">{shortName()}</Text>
          <Text class="hidden min-w-0 shrink truncate text-[13.5px] leading-5 text-foreground @xl:inline">{name()}</Text>
          {summary() ? <Text class={cx(VOICE_META_CLASS, "hidden min-w-0 shrink truncate text-muted-foreground @xl:inline")}>{summary()}</Text> : null}
          {summary() && !hasDetails() ? <Text class={cx(VOICE_META_CLASS, "min-w-0 shrink truncate text-muted-foreground @xl:hidden")}>{languages().join(", ")}</Text> : null}
          {size() ? <Text class={cx(VOICE_META_CLASS, "ms-auto shrink-0 tabular-nums text-muted-foreground")}>{size()}</Text> : null}
        </View>
        {downloading() ? (
          <View class="flex-row items-center gap-1">
            <Spinner class="size-4" />
            {model().downloadProgress === null ? null : <Text class={cx(VOICE_META_CLASS, "tabular-nums text-foreground")}>{`${formatNumberToLocaleString(model().downloadProgress ?? 0)}%`}</Text>}
          </View>
        ) : (
          <Button
            testID={part("-download")}
            variant="ghost"
            size="sm"
            class={SETTINGS_ICON_BUTTON_CLASS}
            disabled={props.requestingId !== null || (consent() && !accepted())}
            accessibilityLabel={`${actionLabel()}: ${name()}`}
            onPress={act}
          >
            <Icon name={model().installed ? "delete-bin" : "download"} class="size-4" />
          </Button>
        )}
      </View>
      {expanded() && detailed() ? (
        <View class={cx("gap-2 pb-3 pt-1", props.onSelect ? "ps-11" : "ps-[1.375rem]")}>
          {model().accuracy ? (
            <Text class={SETTINGS_HELPER_CLASS}>{`${t("settings.voice.page.stt.meta.accuracy")} ${formatNumberToLocaleString(model().accuracy ?? 0)}/5 · ${t("settings.voice.page.stt.meta.speed")} ${formatNumberToLocaleString(model().speed ?? 0)}/5`}</Text>
          ) : null}
          {languages().length ? (
            <Text class={cx(SETTINGS_HELPER_CLASS, languages().length <= 2 && "@xl:hidden")}>
              <Text class="text-foreground">{`${t("settings.voice.page.languages")}:`}</Text>{` ${languages().join(", ")}`}
            </Text>
          ) : null}
        </View>
      ) : null}
      {model().downloadError ? <Text role="alert" class={cx(VOICE_META_CLASS, "break-words text-status-error")}>{model().downloadError}</Text> : null}
      {consent() ? (
        <SettingsCheckboxRow
          testID={part("-license")}
          checked={accepted()}
          onChange={accepted.set}
          label={t("settings.voice.page.localTts.acceptLicense")}
          ariaLabel={t("settings.voice.page.localTts.acceptLicense")}
          footer={(
            <Text role="link" onPress={() => void openUrl(LICENSE_URL)} class="self-start text-[16px] leading-6 text-primary-text hover:underline focus-visible:underline">
              OpenRAIL-M · Supertonic 3
            </Text>
          )}
        />
      ) : null}
    </View>
  );
}

export function VoiceModelList(props: Actions & { models: VoiceModel[] }) {
  const filter = signal("");
  const rows = computed((): ModelRow[] => {
    const query = filter().trim().toLocaleLowerCase(locale());
    const display = new DisplayNames([locale()], { type: "language" });
    return props.models.map((model) => ({
      model,
      languages: (model.languages ?? []).filter((code) => /^[a-z]{2,3}$/.test(code)).map((code) => display.of(code) ?? code),
    })).filter(({ model, languages }) => !query
      || [model.id, modelName(model), model.description, ...languages, ...model.languages ?? [], ...model.speakers ?? []]
        .some((text) => text?.toLocaleLowerCase(locale()).includes(query)));
  });
  const filterLabel = () => t("settings.voice.page.localTts.filterPlaceholder");
  const group = (installed: boolean) => {
    const members = computed(() => rows().filter((row) => row.model.installed === installed));
    const shown = computed(() => members().length > 0);
    return () => shown() ? (
      <View>
        <SettingsGroupTitle>{t(installed ? "settings.voice.page.installed" : "settings.voice.page.localTts.availableToDownload")}</SettingsGroupTitle>
        <Each of={members()} key={(row) => row.model.id}>{(row) => (
          <VoiceModelRow row={row} testID={props.testID} request={props.request} requestingId={props.requestingId} selected={props.selected} onSelect={props.onSelect} />
        )}</Each>
      </View>
    ) : null;
  };
  return (
    <View class="gap-3">
      <VoiceTextInput testID={props.testID ? `${props.testID}-filter` : undefined} label={filterLabel()} placeholder={filterLabel()} value={filter()} onChange={filter.set} clearable clearLabel={t("settings.view.search.clear")} />
      {group(true)}
      {group(false)}
      {filter().trim() && !rows().length ? <Text class={SETTINGS_HELPER_CLASS}>{t("settings.voice.page.localTts.filterNoMatch")}</Text> : null}
    </View>
  );
}
