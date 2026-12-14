import { DesktopAppSettings, DesktopQuickAccessSettings } from "@/components/sections/openchamber/DesktopAppSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { DESKTOP_APP_SETTINGS_WIDTH, desktopAppDirections, desktopAppSavedSettings, desktopAppStatuses } from "../../../src/ui/desktop-app-settings.states";
import { Tagger } from "./tag";

const responses = new Map<string, object>([
  ["desktop_get_launch_at_login", desktopAppStatuses.launchAtLogin],
  ["desktop_get_minimize_to_tray", desktopAppStatuses.minimizeToTray],
  ["desktop_get_keep_awake", desktopAppStatuses.keepAwake],
  ["desktop_get_mini_chat_global_shortcut", desktopAppStatuses.miniChatShortcut],
]);

Object.assign(window, {
  __OPENCHAMBER_ELECTRON__: { runtime: "electron" },
  __OPENCHAMBER_PLATFORM__: "darwin",
  __OPENCHAMBER_LOCAL_ORIGIN__: window.location.origin,
  __OPENCHAMBER_DESKTOP__: { invoke: async (command: string) => responses.get(command) ?? null },
});

const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const target = String(input instanceof Request ? input.url : input);
  if (target.includes("/api/config/settings")) return Response.json(desktopAppSavedSettings);
  return originalFetch(input, init);
};

function tagSections(root: HTMLElement) {
  for (const direction of desktopAppDirections) {
    const frame = root.querySelector(`[data-testid="desktop-${direction}-frame"]`);
    const sections = Array.from(frame?.children ?? []);
    sections[0]?.setAttribute("data-testid", `desktop-${direction}-section`);
    sections[1]?.setAttribute("data-testid", `quick-${direction}`);
  }
}

export function DesktopAppSettingsFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagSections} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 24, padding: 16 }}>
          {desktopAppDirections.map((direction) => (
            <div key={direction} dir={direction} data-testid={`desktop-${direction}-frame`} style={{ width: DESKTOP_APP_SETTINGS_WIDTH, display: "flex", flexDirection: "column", gap: 16 }}>
              <DesktopAppSettings />
              <DesktopQuickAccessSettings />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
