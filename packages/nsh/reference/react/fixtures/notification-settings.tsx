import { NotificationSettings } from "@/components/sections/openchamber/NotificationSettings";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { NOTIFICATION_SETTINGS_UI_STATE, notificationSettingsStates } from "../../../src/ui/notification-settings.states";
import { Tagger } from "./tag";

const SECTIONS = ["delivery", "events", "push", "templates"];

let prepared = false;

function prepare() {
  if (prepared) return;
  prepared = true;
  useUIStore.setState(NOTIFICATION_SETTINGS_UI_STATE);
  if (window.Notification) {
    Object.defineProperty(Notification, "permission", { configurable: true, get: () => "granted" });
    Object.defineProperty(Notification, "requestPermission", { configurable: true, value: async () => "granted" });
  }
}

function tag(root: HTMLElement) {
  for (const { id } of notificationSettingsStates) {
    const unit = root.querySelector(`[data-testid="${id}"]`);
    if (!unit) continue;
    [...unit.children].forEach((section, index) => {
      if (SECTIONS[index]) section.setAttribute("data-testid", `${id}-${SECTIONS[index]}`);
    });
  }
}

export function NotificationSettingsFixture() {
  prepare();
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {notificationSettingsStates.map(({ id, width, direction }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} style={{ display: "flex", flexDirection: "column" }}>
              <NotificationSettings />
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
