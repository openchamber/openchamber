import { Text, View } from "nsh";

import { DEFAULT_SESSION_GOAL_MAX_AUTO_TURNS, SESSION_GOAL_AUDIT_TIMEOUT_MAX_SECONDS, SESSION_GOAL_MAX_AUTO_TURNS_LIMIT } from "@/lib/sessionGoalTurnLimit";
import type { SessionGoalAuditTimeout } from "@/lib/sessionGoalTurnLimit";
import { useUIStore } from "@/stores/useUIStore";
import type { SessionGoalChecker } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Icon } from "./icon";
import { JevAccessNote, SettingsInlineLink } from "./jev-access-note";
import { NumberInput } from "./number-input/number-input";
import {
  SETTINGS_HELPER_CLASS,
  SETTINGS_ICON_BUTTON_CLASS,
  SETTINGS_NUMBER_INPUT_CLASS,
  SETTINGS_NUMBER_STEPPER_ROW_CLASS,
  SettingsChipGroup,
  SettingsFieldRow,
} from "./settings-section";
import { Tooltip } from "./tooltip";

export type SessionGoalCheckerFieldProps = {
  disabled?: boolean;
  jevAvailable?: boolean;
  canSetUpJev?: boolean;
  openClassificationProviders?: () => void;
  testID?: string;
};

export type SessionGoalMaxTurnsFieldProps = {
  disabled?: boolean;
  testID?: string;
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

const openSmallModelSettings = (): void => {
  useUIStore.getState().requestSettingsJump("sessions", "sessions.small-model");
};

export function SessionGoalCheckerField(props: SessionGoalCheckerFieldProps) {
  const checker = select(useUIStore, (state) => state.sessionGoalChecker);
  const jevAvailable = () => props.jevAvailable ?? false;
  const canSetUpJev = () => props.canSetUpJev ?? true;
  const disabled = () => props.disabled ?? false;
  const shown = (): SessionGoalChecker => (jevAvailable() ? checker() : "small-model");

  return (
    <View testID={props.testID} class="gap-1">
      <SettingsFieldRow
        settingsItem="chat.session-goal-checker"
        label={t("settings.openchamber.visual.goal.checkerLabel")}
        info={t("settings.openchamber.visual.goal.checkerInfo")}
      >
        <SettingsChipGroup
          testID={part(props.testID, "checker")}
          accessibilityLabel={t("settings.openchamber.visual.goal.checkerLabel")}
          value={shown()}
          onChange={(value: SessionGoalChecker) => useUIStore.getState().setSessionGoalChecker(value)}
          options={[
            { value: "classifier", label: "Jev", disabled: disabled() || !jevAvailable() },
            { value: "small-model", label: t("settings.openchamber.visual.goal.checker.smallModel"), disabled: disabled() },
          ]}
        />
      </SettingsFieldRow>
      {() =>
        shown() === "classifier" ? <JevAccessNote /> : (
          <Text testID={part(props.testID, "note")} class={SETTINGS_HELPER_CLASS}>
            {jevAvailable()
              ? t("settings.openchamber.visual.goal.checker.viaSmallModel")
              : t("settings.openchamber.visual.goal.checker.jevMissing")}
            {" "}
            <SettingsInlineLink onClick={openSmallModelSettings}>{t("settings.openchamber.visual.goal.checker.smallModelLink")}</SettingsInlineLink>
            {jevAvailable() || !canSetUpJev() ? null : " · "}
            {jevAvailable() || !canSetUpJev() ? null : (
              <SettingsInlineLink onClick={() => props.openClassificationProviders?.()}>{t("settings.jevAccess.setUp")}</SettingsInlineLink>
            )}
          </Text>
        )
      }
    </View>
  );
}

export function SessionGoalMaxTurnsField(props: SessionGoalMaxTurnsFieldProps) {
  const maxTurns = select(useUIStore, (state) => state.sessionGoalMaxAutoTurns);
  const setMaxTurns = (value: number) => useUIStore.getState().setSessionGoalMaxAutoTurns(value);
  const disabled = () => props.disabled ?? false;

  return (
    <SettingsFieldRow
      testID={props.testID}
      settingsItem="chat.session-goal-max-turns"
      label={t("settings.openchamber.visual.goal.maxTurnsLabel")}
      info={t("settings.openchamber.visual.goal.maxTurnsInfo")}
    >
      <View class={SETTINGS_NUMBER_STEPPER_ROW_CLASS}>
        <NumberInput
          testID={part(props.testID, "input")}
          value={maxTurns()}
          onValueChange={(value) => setMaxTurns(Math.floor(value))}
          min={1}
          max={SESSION_GOAL_MAX_AUTO_TURNS_LIMIT}
          step={1}
          disabled={disabled()}
          inputClass={SETTINGS_NUMBER_INPUT_CLASS}
          label={t("settings.openchamber.visual.goal.maxTurnsLabel")}
        />
        <Tooltip content={<Text>{t("settings.common.actions.reset")}</Text>}>
          <Button
            testID={part(props.testID, "reset")}
            size="sm"
            variant="ghost"
            onPress={() => setMaxTurns(DEFAULT_SESSION_GOAL_MAX_AUTO_TURNS)}
            disabled={disabled() || maxTurns() === DEFAULT_SESSION_GOAL_MAX_AUTO_TURNS}
            class={SETTINGS_ICON_BUTTON_CLASS}
            accessibilityLabel={t("settings.openchamber.visual.goal.maxTurnsResetAria")}
          >
            <Icon name="restart" class="size-3.5" />
          </Button>
        </Tooltip>
      </View>
    </SettingsFieldRow>
  );
}

export function SessionGoalAuditTimeoutField(props: SessionGoalMaxTurnsFieldProps) {
  const mode = select(useUIStore, (state) => state.sessionGoalAuditTimeout);
  const seconds = select(useUIStore, (state) => state.sessionGoalAuditTimeoutSeconds);
  const disabled = () => props.disabled ?? false;

  return (
    <SettingsFieldRow
      testID={props.testID}
      settingsItem="chat.session-goal-audit-timeout"
      label={t("settings.openchamber.visual.goal.auditTimeoutLabel")}
      info={t("settings.openchamber.visual.goal.auditTimeoutInfo")}
    >
      <View class={`${SETTINGS_NUMBER_STEPPER_ROW_CLASS} flex-wrap`}>
        <If when={mode() === "custom"}>
          <NumberInput
            testID={part(props.testID, "seconds")}
            value={seconds()}
            onValueChange={(value) => useUIStore.getState().setSessionGoalAuditTimeoutSeconds(Math.floor(value))}
            min={1}
            max={SESSION_GOAL_AUDIT_TIMEOUT_MAX_SECONDS}
            step={1}
            disabled={disabled()}
            inputClass={SETTINGS_NUMBER_INPUT_CLASS}
            label={t("settings.openchamber.visual.goal.auditTimeoutSecondsAria")}
          />
        </If>
        <SettingsChipGroup
          testID={part(props.testID, "mode")}
          accessibilityLabel={t("settings.openchamber.visual.goal.auditTimeoutLabel")}
          value={mode()}
          onChange={(value: SessionGoalAuditTimeout) => useUIStore.getState().setSessionGoalAuditTimeout(value)}
          options={[
            { value: "default", label: t("settings.openchamber.visual.goal.auditTimeout.default"), disabled: disabled() },
            { value: "custom", label: t("settings.openchamber.visual.goal.auditTimeout.custom"), disabled: disabled() },
          ]}
        />
      </View>
    </SettingsFieldRow>
  );
}
