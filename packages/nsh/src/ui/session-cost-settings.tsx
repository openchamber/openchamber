import { batch, signal, Text, View } from "nsh";

import type { SessionCostSettings as SessionCostSettingsValues } from "@/stores/useSessionCostSettingsStore";

import { t } from "../lib/i18n";
import { NumberInput } from "./number-input/number-input";
import { SettingsCheckboxRow, SettingsFieldRow, SettingsSection } from "./settings-section";

export type SessionCostSettingsProps = {
  sessionCostSettings?: SessionCostSettingsValues;
  saveSessionCostSettings?: (changes: Partial<SessionCostSettingsValues>) => void;
  isMobile?: boolean;
  testID?: string;
};

const DEFAULT_SETTINGS: SessionCostSettingsValues = {
  sessionCostAlertsEnabled: false,
  sessionCostWarnThreshold: 5,
  sessionCostCriticalThreshold: 20,
};
const CURRENCY_CODE = "USD";

type ThresholdInputProps = {
  value: number;
  onValueChange: (value: number) => void;
  disabled: boolean;
  ariaLabel: string;
  mobile?: boolean;
  testID?: string;
};

function ThresholdInput(props: ThresholdInputProps) {
  return (
    <View class="w-full min-w-0 flex-row items-center gap-2">
      <NumberInput
        testID={props.testID}
        value={props.value}
        onValueChange={props.onValueChange}
        min={1}
        step={1}
        disabled={props.disabled}
        deferExternalValueWhileFocused
        label={props.ariaLabel}
        decreaseLabel={t("numberInput.actions.decreaseAria")}
        increaseLabel={t("numberInput.actions.increaseAria")}
        mobile={props.mobile}
        class={props.mobile ? "w-[13.5625rem]" : "w-[11.9375rem]"}
      />
      <Text
        testID={props.testID ? `${props.testID}-unit` : undefined}
        class="shrink-0 text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground tabular-nums"
      >
        {CURRENCY_CODE}
      </Text>
    </View>
  );
}

export function SessionCostSettings(props: SessionCostSettingsProps) {
  const localSettings = signal(DEFAULT_SETTINGS);
  const unsavedPair = signal<{ warn: number; critical: number } | null>(null);
  const settings = () => props.sessionCostSettings ?? localSettings();
  const enabled = () => settings().sessionCostAlertsEnabled;
  const warnThreshold = () => unsavedPair()?.warn ?? settings().sessionCostWarnThreshold;
  const criticalThreshold = () => unsavedPair()?.critical ?? settings().sessionCostCriticalThreshold;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const save = (changes: Partial<SessionCostSettingsValues>) => {
    if (props.sessionCostSettings === undefined) {
      localSettings.set({ ...localSettings(), ...changes });
    }
    props.saveSessionCostSettings?.(changes);
  };

  const savePair = (warn: number, critical: number) => {
    if (!(warn > 0 && warn < critical && Number.isFinite(critical))) {
      unsavedPair.set({ warn, critical });
      return;
    }
    batch(() => {
      unsavedPair.set(null);
      save({ sessionCostWarnThreshold: warn, sessionCostCriticalThreshold: critical });
    });
  };

  return (
    <SettingsSection
      testID={props.testID}
      title={t("settings.openchamber.sessionCost.title")}
      contentClass="gap-3"
    >
      <SettingsCheckboxRow
        testID={id("enabled")}
        checked={enabled()}
        onChange={(value: boolean) => save({ sessionCostAlertsEnabled: value })}
        label={t("settings.openchamber.sessionCost.field.enabled")}
        ariaLabel={t("settings.openchamber.sessionCost.field.enabled")}
        info={t("settings.openchamber.sessionCost.field.enabledInfo")}
        settingsItem="sessions.cost-alerts"
      />
      <View>
        <SettingsFieldRow testID={id("warn-row")} label={t("settings.openchamber.sessionCost.field.warnAt")}>
          <ThresholdInput
            testID={id("warn")}
            value={warnThreshold()}
            onValueChange={(value) => savePair(value, criticalThreshold())}
            disabled={!enabled()}
            ariaLabel={t("settings.openchamber.sessionCost.field.warnAtAria")}
            mobile={props.isMobile}
          />
        </SettingsFieldRow>
        <SettingsFieldRow testID={id("critical-row")} label={t("settings.openchamber.sessionCost.field.criticalAt")}>
          <ThresholdInput
            testID={id("critical")}
            value={criticalThreshold()}
            onValueChange={(value) => savePair(warnThreshold(), value)}
            disabled={!enabled()}
            ariaLabel={t("settings.openchamber.sessionCost.field.criticalAtAria")}
            mobile={props.isMobile}
          />
        </SettingsFieldRow>
        {enabled() && unsavedPair() ? (
          <Text testID={id("error")} role="alert" accessibilityLiveRegion="assertive" class="text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-error">
            {t("settings.openchamber.sessionCost.field.orderError")}
          </Text>
        ) : null}
      </View>
    </SettingsSection>
  );
}
