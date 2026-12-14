import { signal, Text, View } from "nsh";

import type { DesktopQuakeMode } from "@/components/sections/openchamber/useDesktopQuakeMode";
import type * as Shortcuts from "@/lib/shortcuts";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Select } from "./select";
import { SETTINGS_SELECT_ROW_TRIGGER_CLASS, SettingsCheckboxRow, SettingsFieldRow } from "./settings-section";
import { ShortcutRecordingDialog } from "./shortcut-recording-dialog";

const QUAKE_HEIGHT_OPTIONS = [0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 1];
const formatHeight = (fraction: number) => `${Math.round(fraction * 100)}%`;

export type QuakeShortcutsModule = Pick<typeof Shortcuts, "formatShortcutForDisplay" | "getCustomizableShortcutActions" | "UNASSIGNED_SHORTCUT">;

export type DesktopSettingsWriteResult = { ok: boolean };

export type DesktopQuakeModeSettingsProps = {
  quake: DesktopQuakeMode;
  miniChatCombo: string | null;
  onReleaseMiniChatShortcut: () => void;
  shortcutOverrides?: Record<string, string>;
  setShortcutOverride?: (actionId: string, combo: string) => void;
  updateDesktopSettings?: (changes: { shortcutOverrides: Record<string, string> }) => Promise<DesktopSettingsWriteResult>;
  shortcuts?: QuakeShortcutsModule;
  testID?: string;
};

export function DesktopQuakeModeSettings(props: DesktopQuakeModeSettingsProps) {
  const editingShortcut = signal(false);
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const overrides = () => props.shortcutOverrides ?? {};
  const shortcutAction = () => props.shortcuts?.getCustomizableShortcutActions().find((action) => action.id === "quake_mode_global") ?? null;
  const recorderOverrides = () => {
    const base = overrides();
    return props.miniChatCombo ? { ...base, mini_chat_global: props.miniChatCombo } : base;
  };
  const heightValue = () => {
    let best = QUAKE_HEIGHT_OPTIONS[0];
    for (const option of QUAKE_HEIGHT_OPTIONS) {
      if (Math.abs(option - props.quake.heightFraction) < Math.abs(best - props.quake.heightFraction)) best = option;
    }
    return String(best);
  };
  const comboText = () => {
    const combo = props.quake.combo;
    if (!combo) return t("settings.openchamber.keyboardShortcuts.unassigned");
    return props.shortcuts?.formatShortcutForDisplay(combo) ?? combo;
  };

  const handleRecorderSave = (_actionId: string, combo: string, replaceActionId?: string) => {
    void props.quake.saveShortcut(combo).then((saved) => {
      if (!saved || !replaceActionId) return;
      if (replaceActionId === "mini_chat_global") {
        props.onReleaseMiniChatShortcut();
        return;
      }
      const unassigned = props.shortcuts?.UNASSIGNED_SHORTCUT ?? "";
      props.setShortcutOverride?.(replaceActionId, unassigned);
      void props.updateDesktopSettings?.({ shortcutOverrides: { ...overrides(), [replaceActionId]: unassigned } });
    });
  };

  return (
    <View testID={props.testID}>
      {props.quake.supported ? (
        <>
          <SettingsCheckboxRow
            testID={id("enabled")}
            settingsItem="sessions.desktop-quake-mode"
            checked={props.quake.enabled}
            onChange={(checked: boolean) => {
              if (checked === props.quake.enabled) return;
              props.quake.setEnabled(checked);
            }}
            disabled={props.quake.isSaving}
            label={t("settings.openchamber.desktopNetwork.field.quakeMode")}
            info={t("settings.openchamber.desktopNetwork.field.quakeModeDescription")}
            ariaLabel={t("settings.openchamber.desktopNetwork.field.quakeModeAria")}
          />

          {props.quake.enabled ? (
            <SettingsFieldRow
              testID={id("shortcut")}
              label={t("settings.openchamber.desktopNetwork.field.quakeModeShortcut")}
              info={t("settings.openchamber.desktopNetwork.field.quakeModeShortcutDescription")}
              description={
                props.quake.combo && !props.quake.active ? (
                  <Text testID={id("inactive")} class="block text-[12.5px] leading-[18px] text-status-warning">
                    {t("settings.openchamber.desktopNetwork.field.quakeModeShortcutInactive")}
                  </Text>
                ) : undefined
              }
            >
              <View testID={id("combo")} class="min-w-32 items-center justify-center rounded-md bg-tile-inset px-2 py-1 text-center">
                <Text class="text-center text-[12.5px] leading-[18px] text-foreground">{comboText()}</Text>
              </View>
              <Button
                testID={id("edit")}
                variant="secondary"
                size="xs"
                class="font-normal"
                disabled={props.quake.isSaving}
                label={t("settings.openchamber.keyboardShortcuts.actions.edit")}
                onPress={() => editingShortcut.set(true)}
              />
              {props.quake.storedCombo ? (
                <Button
                  testID={id("reset")}
                  variant="ghost"
                  size="xs"
                  class="font-normal"
                  disabled={props.quake.isSaving}
                  label={t("settings.common.actions.reset")}
                  onPress={() => void props.quake.saveShortcut(null)}
                />
              ) : null}
            </SettingsFieldRow>
          ) : null}

          {props.quake.enabled ? (
            <SettingsFieldRow
              testID={id("height")}
              label={t("settings.openchamber.desktopNetwork.field.quakeModeHeight")}
              info={t("settings.openchamber.desktopNetwork.field.quakeModeHeightDescription")}
            >
              <Select
                testID={id("height-select")}
                options={QUAKE_HEIGHT_OPTIONS.map((option) => ({ value: String(option), title: formatHeight(option) }))}
                value={heightValue()}
                onValueChange={(value: string) => {
                  const parsed = Number(value);
                  if (Number.isFinite(parsed)) props.quake.setHeight(parsed);
                }}
                disabled={props.quake.isSaving}
                label={t("settings.openchamber.desktopNetwork.field.quakeModeHeightAria")}
                triggerClass={SETTINGS_SELECT_ROW_TRIGGER_CLASS}
              />
            </SettingsFieldRow>
          ) : null}

          <ShortcutRecordingDialog
            action={editingShortcut() ? shortcutAction() : null}
            overrides={recorderOverrides()}
            onSave={handleRecorderSave}
            onOpenChange={(open: boolean) => {
              if (!open) editingShortcut.set(false);
            }}
            maxChords={1}
            maxKeys={5}
          />
        </>
      ) : null}
    </View>
  );
}
