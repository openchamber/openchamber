import { View } from "nsh";

import { doneHintSwitchState } from "@/components/sections/openchamber/doneHintSwitch";
import { updateDesktopSettings } from "@/lib/persistence";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { JevAccessNote } from "./jev-access-note";
import { Select } from "./select";
import {
  SETTINGS_OPTION_STACK_CLASS,
  SETTINGS_SELECT_ROW_TRIGGER_CLASS,
  SettingsCheckboxRow,
  SettingsFieldRow,
  SettingsSection,
} from "./settings-section";

type SessionWorkPreferences = Pick<ReturnType<typeof useUIStore.getState>,
  | "sessionWorkEnabled"
  | "setSessionWorkEnabled"
  | "sessionDoneHintEnabled"
  | "setSessionDoneHintEnabled"
  | "sessionWorkAutoDoneDays"
  | "setSessionWorkAutoDoneDays"
>;

export type SessionWorkSettingsProps = {
  preferences?: SessionWorkPreferences;
  vscodeRuntime?: boolean;
  jevAvailable?: boolean;
  jevAccessNoteProps?: Parameters<typeof JevAccessNote>[0];
  showChatsSection?: boolean;
  setShowChatsSection?: (show: boolean) => void;
  showSubagentSessions?: boolean;
  setShowSubagentSessions?: (show: boolean) => void;
  autoDoneDayOptions?: readonly number[];
  resetAutoDoneCooldown?: () => void;
  testID?: string;
};

const DEFAULT_AUTO_DONE_DAY_OPTIONS = [0, 3, 7, 14, 30] as const;

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export function SessionWorkSettings(props: SessionWorkSettingsProps) {
  const storedEnabled = select(useUIStore, (state) => state.sessionWorkEnabled);
  const storedDoneHint = select(useUIStore, (state) => state.sessionDoneHintEnabled);
  const storedAutoDoneDays = select(useUIStore, (state) => state.sessionWorkAutoDoneDays);
  const ui = () => useUIStore.getState();
  const id = props.testID;

  const dayLabel = (days: number) =>
    days === 0 ? t("settings.openchamber.sessionWork.field.autoDoneOff") : t("settings.openchamber.sessionWork.field.autoDoneDays", { count: days });

  return () => {
    const preferences = props.preferences;
    const enabled = preferences?.sessionWorkEnabled ?? storedEnabled();
    const saved = preferences?.sessionDoneHintEnabled ?? storedDoneHint();
    const doneHintSwitch = doneHintSwitchState({ saved, workEnabled: enabled, jevAvailable: props.jevAvailable === true });
    const days = preferences?.sessionWorkAutoDoneDays ?? storedAutoDoneDays();
    const values = new Set<number>(props.autoDoneDayOptions ?? DEFAULT_AUTO_DONE_DAY_OPTIONS);
    if (days > 0) values.add(days);
    const dayOptions = [...values].sort((a, b) => a - b);
    return (
      <SettingsSection
        testID={id}
        title={t("settings.layout.sessions.sidebar.title")}
        settingsItem="sessions.work"
        contentClass="gap-3"
      >
        <View class={SETTINGS_OPTION_STACK_CLASS}>
          {props.vscodeRuntime ? null : (
            <SettingsCheckboxRow
              testID={part(id, "show-chats")}
              settingsItem="sessions.show-chats"
              checked={props.showChatsSection ?? true}
              onChange={(checked: boolean) => {
                props.setShowChatsSection?.(checked);
                void updateDesktopSettings({ sidebarShowChatsSection: checked });
              }}
              label={t("settings.openchamber.defaults.field.showChats")}
              ariaLabel={t("settings.openchamber.defaults.field.showChats")}
            />
          )}
          <SettingsCheckboxRow
            testID={part(id, "show-subagents")}
            settingsItem="sessions.show-subagents"
            checked={props.showSubagentSessions ?? true}
            onChange={(checked: boolean) => {
              props.setShowSubagentSessions?.(checked);
              void updateDesktopSettings({ sidebarShowSubagentSessions: checked });
            }}
            label={t("settings.openchamber.defaults.field.showSubagents")}
            ariaLabel={t("settings.openchamber.defaults.field.showSubagents")}
            info={t("settings.openchamber.defaults.field.showSubagentsInfo")}
          />
          <SettingsCheckboxRow
            testID={part(id, "work-enabled")}
            settingsItem="sessions.work-enabled"
            checked={enabled}
            onChange={(checked: boolean) => (preferences ?? ui()).setSessionWorkEnabled(checked)}
            label={t("settings.openchamber.sessionWork.field.enabled")}
            ariaLabel={t("settings.openchamber.sessionWork.field.enabled")}
            info={t("settings.openchamber.sessionWork.info")}
          />
          <SettingsCheckboxRow
            testID={part(id, "done-hint")}
            settingsItem="sessions.work-done-hint"
            checked={doneHintSwitch.checked}
            onChange={(checked: boolean) => (preferences ?? ui()).setSessionDoneHintEnabled(checked)}
            disabled={doneHintSwitch.disabled}
            label={t("settings.openchamber.sessionWork.field.doneHint")}
            ariaLabel={t("settings.openchamber.sessionWork.field.doneHint")}
            info={t("settings.openchamber.sessionWork.field.doneHintInfo")}
            footer={doneHintSwitch.showAccessNote ? <JevAccessNote {...props.jevAccessNoteProps} testID={part(id, "access")} /> : undefined}
          />
        </View>
        <SettingsFieldRow
          testID={part(id, "auto-done-row")}
          settingsItem="sessions.work-auto-done"
          label={t("settings.openchamber.sessionWork.field.autoDone")}
          info={t("settings.openchamber.sessionWork.field.autoDoneInfo")}
        >
          <Select
            testID={part(id, "auto-done")}
            label={t("settings.openchamber.sessionWork.field.autoDone")}
            value={String(days)}
            disabled={!enabled}
            align="end"
            triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
            options={dayOptions.map((value) => ({ value: String(value), title: dayLabel(value) }))}
            onValueChange={(value) => {
              const parsed = Number.parseInt(value, 10);
              if (!Number.isFinite(parsed)) return;
              if (parsed > 0) props.resetAutoDoneCooldown?.();
              (preferences ?? ui()).setSessionWorkAutoDoneDays(parsed);
            }}
          />
        </SettingsFieldRow>
      </SettingsSection>
    );
  };
}
