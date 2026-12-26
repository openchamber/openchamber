import { cleanup, computed, signal, Text, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { Input } from "nsh/base";

import type { useCustomServerVoices, VoiceListFailure } from "@/hooks/useCustomServerVoices";
import { useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { select } from "../state/bind";
import { FieldEdges } from "./input/input";
import { SettingsInlineLink } from "./jev-access-note";
import { LongVoicePicker } from "./long-voice-picker";
import { Select } from "./select";
import { SETTINGS_SELECT_ROW_TRIGGER_CLASS, SettingsStackedField } from "./settings-section";

export const VOICE_TEXT_INPUT_CLASS =
  "w-full min-w-0 h-8 rounded-md bg-field-bg px-3 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4)]";

export type CompatibleVoiceList = ReturnType<typeof useCustomServerVoices>["list"];

export type CompatibleVoiceFieldProps = {
  committedUrl: string;
  keyRevision: number;
  children?: JSX.Element;
  voiceList?: CompatibleVoiceList;
  retryVoiceList?: () => void;
  testID?: string;
};

const CUSTOM_VOICE_ITEM = "custom";
const VOICE_ITEM_PREFIX = "voice:";
const LONG_VOICE_LIST = 100;
const VOICE_PLACEHOLDER = "af_sky";

const VOICE_LIST_FAILURE_LINE = {
  invalid_base_url: { text: "settings.voice.page.voiceList.invalidUrl", action: null },
  remote_disabled: { text: "settings.voice.page.voiceList.remoteDisabled", action: null },
  enterprise_mode: null,
  rejected_key: { text: "settings.voice.page.voiceList.keyRejected", action: "settings.voice.page.voiceList.retry" },
  key_not_sent: { text: "settings.voice.page.voiceList.keyNotSent", action: "settings.voice.page.voiceList.sendKey" },
  unreachable: { text: "settings.voice.page.voiceList.unreachable", action: "settings.voice.page.voiceList.retry" },
  redirected: { text: "settings.voice.page.voiceList.redirected", action: null },
  list_too_large: { text: "settings.voice.page.voiceList.tooLarge", action: null },
  upstream_error: { text: "settings.voice.page.voiceList.failed", action: "settings.voice.page.voiceList.retry" },
} as const satisfies Record<VoiceListFailure, { text: I18nKey; action: I18nKey | null } | null>;

type LineKey = NonNullable<(typeof VOICE_LIST_FAILURE_LINE)[VoiceListFailure]>["text" | "action"];
const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);
const line = (key: LineKey | undefined) => key ? t(key) : "";

function VoiceListAction(props: { testID?: string; label: string; retry: () => void; restoreFocus: () => void }) {
  let focused = false;
  cleanup(() => {
    if (focused) queueMicrotask(props.restoreFocus);
  });
  return (
    <View class="shrink-0" onFocusIn={() => { focused = true; }} onFocusOut={() => { focused = false; }}>
      <SettingsInlineLink testID={props.testID} onClick={props.retry}>{props.label}</SettingsInlineLink>
    </View>
  );
}

export function CompatibleVoiceField(props: CompatibleVoiceFieldProps) {
  const serverUrl = select(useConfigStore, (state) => state.openaiCompatibleUrl);
  const voice = select(useConfigStore, (state) => state.openaiCompatibleVoice);
  const setVoice = (next: string) => useConfigStore.getState().setOpenaiCompatibleVoice(next);
  const customFor = signal<string | null>(null);
  const inputFocused = signal(false);
  let input: ViewRef | null = null;
  let longTrigger: ViewRef | null = null;

  const baseURL = () => serverUrl().trim();
  const voices = computed(() => props.voiceList?.kind === "listed" && props.voiceList.voices.length > 0 ? props.voiceList.voices : null);
  const picker = computed(() => {
    const count = voices()?.length ?? 0;
    return count > LONG_VOICE_LIST ? "long" : count > 0 ? "short" : null;
  });
  const showInput = computed(() => !voices()?.includes(voice()) || customFor() === baseURL() || inputFocused());
  const failure = computed(() => props.voiceList?.kind === "failed" ? VOICE_LIST_FAILURE_LINE[props.voiceList.code] : null);
  const hasAction = computed(() => Boolean(failure()?.action));

  const pickCustom = () => customFor.set(baseURL());
  const pickVoice = (next: string) => {
    customFor.set(null);
    setVoice(next);
  };
  const restoreFocus = () => {
    if (picker() === "long") longTrigger?.focus();
    else if (picker() === null) input?.focus();
  };

  return (
      <SettingsStackedField
        testID={props.testID}
        label={t("settings.voice.page.field.voice")}
        info={t("settings.voice.page.field.voiceIdentifierHint")}
        descriptionPlacement="after"
        description={
          <View testID={part(props.testID, "status")} accessibilityLiveRegion="polite" class="min-h-[18px] flex-row items-start gap-2 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">
            <Text class="min-w-0 shrink break-words">{line(failure()?.text)}</Text>
            {hasAction() ? (
              <VoiceListAction
                testID={part(props.testID, "action")}
                label={line(failure()?.action)}
                retry={() => props.retryVoiceList?.()}
                restoreFocus={restoreFocus}
              />
            ) : null}
          </View>
        }
      >
        {picker() === "long" ? (
          <LongVoicePicker
            testID={part(props.testID, "long")}
            voices={voices() ?? []}
            value={showInput() ? null : voice()}
            onPick={pickVoice}
            onPickCustom={pickCustom}
            triggerRef={(node: ViewRef | null) => { longTrigger = node; }}
          />
        ) : picker() === "short" ? (
          <Select
            testID={part(props.testID, "select")}
            label={t("settings.voice.page.field.voice")}
            value={showInput() ? CUSTOM_VOICE_ITEM : `${VOICE_ITEM_PREFIX}${voice()}`}
            onValueChange={(item) => {
              if (item === CUSTOM_VOICE_ITEM) pickCustom();
              else pickVoice(item.slice(VOICE_ITEM_PREFIX.length));
            }}
            options={[
              ...(voices() ?? []).map((entry) => ({ value: `${VOICE_ITEM_PREFIX}${entry}`, title: entry })),
              { value: CUSTOM_VOICE_ITEM, title: t("settings.voice.page.field.voiceCustom"), separated: true },
            ]}
            triggerClass={`${SETTINGS_SELECT_ROW_TRIGGER_CLASS} shrink-0`}
            renderValue={(option) => <Text class="min-w-0 shrink truncate">{option?.title}</Text>}
          />
        ) : null}
        {showInput() ? (
          <View style={{ direction: "ltr" }} class="group relative w-full min-w-0 shrink">
            <Input
              testID={part(props.testID, "input")}
              ref={(node) => { input = node; }}
              role="textbox"
              value={voice()}
              onFocus={() => inputFocused.set(true)}
              onBlur={() => {
                if (voices() !== null) pickCustom();
                inputFocused.set(false);
              }}
              onChange={({ value }) => {
                pickCustom();
                setVoice(value);
              }}
              placeholder={VOICE_PLACEHOLDER}
              accessibilityLabel={picker() ? t("settings.voice.page.field.voiceCustomInput") : t("settings.voice.page.field.voice")}
              autoCapitalize="none"
              autoComplete="off"
              submitBehavior="submit"
              class={`${VOICE_TEXT_INPUT_CLASS} text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-foreground placeholder:text-muted-foreground`}
            />
            <FieldEdges radius={6} />
          </View>
        ) : null}
        {props.children}
      </SettingsStackedField>
  );
}
