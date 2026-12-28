import { signal, Text, View } from "nsh";
import type { InputRef } from "nsh";
import { Input } from "nsh/base";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { FIELD_SURFACE, FieldEdges } from "./input/input";
import { SettingsFieldRow, SettingsSection } from "./settings-section";

export type OutboundProxySetting = {
  saved: string | null;
  draft: string;
  setDraft: (value: string) => void;
  loadFailed: boolean;
  saving: boolean;
  save: (value: string) => Promise<boolean>;
};

export type OutboundProxySettingsProps = {
  outboundProxySetting?: OutboundProxySetting;
  initialSubmitError?: "invalid" | "saveFailed";
  testID?: string;
};

function isProxyUrl(value: string): boolean {
  return value === "" || (/^https?:\/\/[^/@?#\\\s]+\/?$/i.test(value) && URL.canParse(value));
}

export function OutboundProxySettings(props: OutboundProxySettingsProps) {
  const invalid = signal(props.initialSubmitError === "invalid");
  const saveFailed = signal(props.initialSubmitError === "saveFailed");
  const submitting = signal(false);
  let input: InputRef | undefined;

  const draft = () => props.outboundProxySetting?.draft ?? "";
  const inputDisabled = () =>
    props.outboundProxySetting?.saved == null || props.outboundProxySetting.saving || submitting();
  const saveDisabled = () => inputDisabled() || draft().trim() === props.outboundProxySetting?.saved;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const label = () => t("settings.outboundProxy.url");
  const status = () => {
    if (invalid()) return t("settings.outboundProxy.invalid");
    if (saveFailed()) return t("settings.outboundProxy.saveFailed");
    return props.outboundProxySetting?.loadFailed ? t("settings.outboundProxy.loadFailed") : undefined;
  };

  const submit = async () => {
    const setting = props.outboundProxySetting;
    if (!setting || saveDisabled()) return;
    const value = draft().trim();
    if (!isProxyUrl(value)) {
      invalid.set(true);
      return;
    }

    saveFailed.set(false);
    submitting.set(true);
    try {
      saveFailed.set(!(await setting.save(value)));
    } catch {
      saveFailed.set(true);
    } finally {
      submitting.set(false);
    }
  };

  return (
    <SettingsSection title={t("settings.outboundProxy.title")}>
      <View testID={props.testID}>
        <SettingsFieldRow
          label={(
            <View
              testID={id("label")}
              focusable={false}
              accessible={false}
              onPress={() => {
                if (!inputDisabled()) input?.focus();
              }}
            >
              <Text>{label()}</Text>
            </View>
          )}
          info={t("settings.outboundProxy.help")}
          settingsItem="general.outbound-proxy"
        >
          <View
            testID={id("input")}
            class={`${FIELD_SURFACE} h-8 max-[1025px]:pointer-coarse:h-9 w-full max-w-64 min-w-0 shrink @xl:w-[13.875rem] @xl:max-[1025px]:pointer-coarse:w-[251px] flex-row items-center px-2.5 ${inputDisabled() ? "opacity-50 pointer-events-none" : ""}`}
            style={{ direction: "ltr" }}
          >
            <FieldEdges radius={7} invalid={invalid()} />
            <Input
              ref={(node) => { input = node; }}
              value={draft()}
              placeholder="http://127.0.0.1:7890"
              keyboardType="url"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={2048}
              submitBehavior="submit"
              disabled={inputDisabled()}
              readonly={inputDisabled()}
              accessibilityLabel={label()}
              accessibilityDescription={invalid() || saveFailed() ? status() : undefined}
              accessibilityState={{ disabled: inputDisabled(), invalid: invalid() }}
              class="h-[21px] flex-1 bg-transparent text-[14px] max-[1025px]:pointer-coarse:h-[23px] max-[1025px]:pointer-coarse:text-[16px] text-foreground placeholder:text-muted-foreground selection:bg-interactive-selection"
              style={{ writingDirection: "ltr" }}
              onChange={({ value }) => {
                if (inputDisabled()) return;
                props.outboundProxySetting?.setDraft(value);
                invalid.set(false);
                saveFailed.set(false);
              }}
              onSubmit={() => void submit()}
            />
          </View>
          <Button
            testID={id("save")}
            disabled={saveDisabled()}
            accessibilityLabel={t("settings.outboundProxy.save")}
            class="group"
            onPress={() => void submit()}
          >
            <View class="pointer-events-none absolute inset-0 rounded-[7px] group-focus-visible:bg-interactive-hover" />
            <Text>{t("settings.outboundProxy.save")}</Text>
          </Button>
        </SettingsFieldRow>
        <View
          testID={status() ? id("status") : undefined}
          class="min-h-5"
          accessibilityLiveRegion={saveFailed() && !invalid() ? "none" : "polite"}
          accessibilityLabel={status()}
        >
          {status() ? (
            <Text class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground">{status()}</Text>
          ) : null}
        </View>
      </View>
    </SettingsSection>
  );
}
