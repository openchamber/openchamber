import { useLayoutEffect, useState } from "react";

import { OpenChamberVisualSettings } from "@/components/sections/openchamber/OpenChamberVisualSettings";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CUSTOM_FONT_ID, DEFAULT_MONO_FONT, DEFAULT_UI_FONT } from "@/lib/fontOptions";
import { useI18n, useI18nStore } from "@/lib/i18n";
import { invalidateSettingsCache } from "@/lib/persistence";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { DEFAULT_EDITOR_FONT_SIZE, useUIStore } from "@/stores/useUIStore";

import { visualSettingStates } from "../../../src/ui/open-chamber-visual-settings.states";
import type { VisualFixtureRuntime } from "../../../src/ui/open-chamber-visual-settings.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

function FixtureContent() {
  const { label, t } = useI18n();
  const [runtime, setRuntime] = useState<VisualFixtureRuntime>("web");
  const changeRuntime = (next: VisualFixtureRuntime) => {
    Object.defineProperty(navigator, "standalone", { configurable: true, value: next === "pwa" });
    Object.assign(window, {
      __OPENCHAMBER_SURFACE__: next === "mobile" ? "mobile" : "desktop",
      __OPENCHAMBER_ELECTRON__: next === "desktop" ? { runtime: "electron", nativeFrame: false } : undefined,
      __OPENCHAMBER_PLATFORM__: next === "desktop" ? "linux" : undefined,
      __VSCODE_CONFIG__: next === "vscode" ? { panelType: "settings" } : undefined,
    });
    window.dispatchEvent(new Event("resize"));
    setRuntime(next);
  };
  const tag = (root: HTMLElement) => {
    for (const { id } of visualSettingStates) {
      const frame = root.querySelector(`[data-testid="${id}"]`);
      if (!frame) continue;
      const aria = (selector: string, name: string, suffix: string) => {
        [...frame.querySelectorAll(selector)].find((element) => element.getAttribute("aria-label") === name)
          ?.setAttribute("data-testid", `${id}-${suffix}`);
      };
      const area = (settingsItem: string) => frame.querySelector(`[data-settings-item="${settingsItem}"]`);
      area("appearance.session-activity")?.setAttribute("data-testid", `${id}-session-activity`);
      area("appearance.animated-activity-indicators")?.querySelector('[role="checkbox"],input[type="checkbox"]')?.setAttribute("data-testid", `${id}-activity-toggle`);
      area("appearance.scrollbars-vscode")?.querySelector('[role="checkbox"],input[type="checkbox"]')?.setAttribute("data-testid", `${id}-scrollbars`);
      aria("button", t("settings.openchamber.visual.field.selectInterfaceFontAria"), "interface-font");
      aria("button", t("settings.openchamber.visual.field.selectCodeFontAria"), "code-font");
      aria("button", t("settings.openchamber.visual.actions.resetInterfaceFontAria"), "interface-font-reset");
      aria("button", t("settings.openchamber.visual.actions.resetCodeFontAria"), "code-font-reset");
      const custom = [...frame.querySelectorAll("input")].filter((element) => element.getAttribute("aria-label") === t("settings.openchamber.visual.field.customFontAria"));
      custom[0]?.setAttribute("data-testid", `${id}-interface-font-custom`);
      custom[1]?.setAttribute("data-testid", `${id}-code-font-custom`);
      aria("button", t("settings.openchamber.visual.actions.resetChatFontSizeAria"), "chat-size-reset");
      aria("button", t("settings.openchamber.visual.actions.resetEditorFontSizeAria"), "editor-size-reset");
      aria("button", t("settings.appearance.language.select"), "language");
      aria("button", t("settings.openchamber.visual.field.selectTimeFormatAria"), "time-format");
      aria("button", t("settings.openchamber.visual.field.selectWeekStartAria"), "week-start");
      aria("button", t("settings.openchamber.visual.field.pwaInstallOrientationAria"), "pwa-orientation");
      aria("button", t("settings.openchamber.visual.actions.resetInstallOrientationAria"), "pwa-orientation-reset");
      aria("button", t("settings.openchamber.visual.field.mobileKeyboardModeAria"), "keyboard-mode");
      aria("button", t("settings.openchamber.visual.actions.resetMobileKeyboardModeAria"), "keyboard-mode-reset");
      aria("input", t("settings.openchamber.visual.field.pwaInstallAppNameAria"), "pwa-name");
      aria("button", t("settings.openchamber.visual.actions.resetInstallAppNameAria"), "pwa-name-reset");
    }
  };
  return (
    <TooltipProvider>
      <PortalsInFixture />
      <Tagger apply={tag} />
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        <div className="flex flex-wrap gap-2">
          <Button data-testid="visual-mode-web" onClick={() => changeRuntime("web")}>Web</Button>
          <Button data-testid="visual-mode-pwa" onClick={() => changeRuntime("pwa")}>PWA</Button>
          <Button data-testid="visual-mode-mobile" onClick={() => changeRuntime("mobile")}>Mobile</Button>
          <Button data-testid="visual-mode-desktop" onClick={() => changeRuntime("desktop")}>Desktop</Button>
          <Button data-testid="visual-mode-vscode" onClick={() => changeRuntime("vscode")}>VS Code</Button>
          <Button data-testid="visual-enterprise" onClick={() => {
            useUIStore.setState({ uiFont: "inter", monoFont: "jetbrains-mono" });
            useEnterprisePolicyStore.setState((state) => ({ status: "known", enterpriseMode: !state.enterpriseMode }));
          }}>Enterprise</Button>
          <Button data-testid="visual-custom" onClick={() => useUIStore.setState({
            uiFont: CUSTOM_FONT_ID, monoFont: CUSTOM_FONT_ID, customUiFont: "System UI", customMonoFont: "Menlo",
          })}>{t("settings.openchamber.visual.field.customFont")}</Button>
          <Button data-testid="visual-hebrew" onClick={() => void useI18nStore.getState().setLocale("he")}>{label("he")}</Button>
        </div>
        {visualSettingStates.map(({ id, width, dir, visibleSettings }) => (
          <div key={id} dir={dir} data-testid={`${id}-frame`} style={{ width }} className="@container">
            <div data-testid={id}>
              <OpenChamberVisualSettings key={runtime} visibleSettings={visibleSettings} />
            </div>
          </div>
        ))}
      </div>
    </TooltipProvider>
  );
}

export function OpenChamberVisualSettingsFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const ui = useUIStore.getState();
    const enterprise = useEnterprisePolicyStore.getState();
    const session = useSessionDisplayStore.getState();
    const originalFetch = window.fetch;
    const standalone = Object.getOwnPropertyDescriptor(navigator, "standalone");
    const globals = ["__OPENCHAMBER_SURFACE__", "__OPENCHAMBER_ELECTRON__", "__OPENCHAMBER_PLATFORM__", "__VSCODE_CONFIG__"];
    const original = globals.map((key) => [key, Object.getOwnPropertyDescriptor(window, key)] as const);
    const settings = { pwaAppName: "OpenChamber preview", pwaOrientation: "portrait", mobileKeyboardMode: "resize-content" };
    window.fetch = async (input, options) => {
      const url = input instanceof Request ? input.url : input.toString();
      return url.includes("/api/config/settings") ? Response.json(settings) : originalFetch(input, options);
    };
    invalidateSettingsCache();
    useUIStore.setState({
      fontSize: 100, chatFontSize: 115, padding: 100, terminalFontSize: 15, editorFontSize: DEFAULT_EDITOR_FONT_SIZE,
      uiFont: DEFAULT_UI_FONT, monoFont: DEFAULT_MONO_FONT, customUiFont: "", customMonoFont: "", uiFontWeight: "regular",
      timeFormatPreference: "auto", weekStartPreference: "auto", mobileKeyboardMode: "resize-content", inputBarOffset: 0,
      desktopWindowControlsPosition: "right", desktopWindowControlsStyle: "classic", alwaysShowScrollbars: false,
    });
    useEnterprisePolicyStore.setState({ enterpriseMode: false });
    useSessionDisplayStore.setState({ animatedActivityIndicators: false });
    setReady(true);
    return () => {
      window.fetch = originalFetch;
      if (standalone) Object.defineProperty(navigator, "standalone", standalone);
      else Reflect.deleteProperty(navigator, "standalone");
      for (const [key, descriptor] of original) {
        if (descriptor) Object.defineProperty(window, key, descriptor);
        else Reflect.deleteProperty(window, key);
      }
      invalidateSettingsCache();
      useUIStore.setState(ui);
      useEnterprisePolicyStore.setState(enterprise);
      useSessionDisplayStore.setState(session);
    };
  }, []);
  return ready ? <LogoProviders><FixtureContent /></LogoProviders> : null;
}
