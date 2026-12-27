import { colorScheme, signal, View } from "nsh";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { CUSTOM_FONT_ID, DEFAULT_MONO_FONT, DEFAULT_UI_FONT } from "@/lib/fontOptions";
import { getDefaultTheme } from "@/lib/theme/themes";
import { DEFAULT_EDITOR_FONT_SIZE, useUIStore } from "@/stores/useUIStore";

import { label, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { OpenChamberVisualSettings } from "../../src/ui/open-chamber-visual-settings";
import { defaultInstallName, visualSettingStates } from "../../src/ui/open-chamber-visual-settings.states";
import type { VisualFixtureRuntime } from "../../src/ui/open-chamber-visual-settings.states";
import { themeContext } from "../../src/ui/theme-appearance-picker.states";
import { provide, provideToEveryHook } from "../../src/state/hooks/use-hook";
import { probe } from "../probe";

const themes = [getDefaultTheme(false), getDefaultTheme(true)];

export function OpenChamberVisualSettingsFixture() {
  const theme = themeContext({
    id: "visual-theme", width: 720, direction: "ltr", mode: colorScheme() === "dark" ? "dark" : "light", available: themes,
  });
  provideToEveryHook(provide(ThemeSystemContext, () => theme));
  const runtime = signal<VisualFixtureRuntime>("web");
  const blocked = signal(false);
  const activity = signal(false);
  const savedName = signal("OpenChamber preview");
  useUIStore.setState({
    fontSize: 100, chatFontSize: 115, padding: 100, terminalFontSize: 15, editorFontSize: DEFAULT_EDITOR_FONT_SIZE,
    uiFont: DEFAULT_UI_FONT, monoFont: DEFAULT_MONO_FONT, customUiFont: "", customMonoFont: "", uiFontWeight: "regular",
    timeFormatPreference: "auto", weekStartPreference: "auto", mobileKeyboardMode: "resize-content", inputBarOffset: 0,
    desktopWindowControlsPosition: "right", desktopWindowControlsStyle: "classic", alwaysShowScrollbars: false,
  });
  const web = () => runtime() === "web" || runtime() === "pwa" || runtime() === "mobile";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row flex-wrap gap-2">
        <Button testID="visual-mode-web" label="Web" onPress={() => runtime.set("web")} />
        <Button testID="visual-mode-pwa" label="PWA" onPress={() => runtime.set("pwa")} />
        <Button testID="visual-mode-mobile" label="Mobile" onPress={() => runtime.set("mobile")} />
        <Button testID="visual-mode-desktop" label="Desktop" onPress={() => runtime.set("desktop")} />
        <Button testID="visual-mode-vscode" label="VS Code" onPress={() => runtime.set("vscode")} />
        <Button testID="visual-enterprise" label="Enterprise" onPress={() => {
          useUIStore.setState({ uiFont: "inter", monoFont: "jetbrains-mono" });
          blocked.set(!blocked());
        }} />
        <Button testID="visual-custom" label={t("settings.openchamber.visual.field.customFont")} onPress={() => {
          useUIStore.setState({ uiFont: CUSTOM_FONT_ID, monoFont: CUSTOM_FONT_ID, customUiFont: "System UI", customMonoFont: "Menlo" });
        }} />
        <Button testID="visual-name-loaded" label={savedName() === "Saved name" ? "Name loaded" : "Load name"}
          onPress={() => { setTimeout(() => savedName.set("Saved name"), 1500); }} />
        <Button testID="visual-hebrew" label={label("he")} onPress={() => void showLocale("he")} />
      </View>
      {visualSettingStates.map(({ id, width, dir, visibleSettings }) => (
        <View testID={`${id}-frame`} class="@container" style={{ width, direction: dir }}>
          <OpenChamberVisualSettings
            testID={id} visibleSettings={visibleSettings} isMobile={runtime() === "mobile" || undefined} isVSCode={runtime() === "vscode"}
            showWindowControlsPosition={runtime() === "desktop"} showPwaInstallName={web() && runtime() !== "pwa"} showPwaOrientation={web()}
            showMobileKeyboardMode={web()} webFontsBlocked={blocked()}
            defaultPwaAppName={defaultInstallName} pwaAppName={savedName()} pwaOrientation="portrait"
            animatedActivity={{ value: activity(), onChange: (enabled) => { activity.set(enabled); probe(`activity:${enabled}`)(); } }}
            saveSettings={(patch) => probe(`settings:${JSON.stringify(patch)}`)()}
          />
        </View>
      ))}
    </View>
  );
}
