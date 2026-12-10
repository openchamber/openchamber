import { Notifications } from "nsh";
import { createWebAPIs } from "@web/api";

import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { NotificationPayload, NotificationsAPI, RuntimeAPIs } from "@/lib/api/types";
import { provide, provideToEveryHook } from "./hooks/use-hook";

// The web's notifications read the page (document focus, window.location, the browser's Notification); in NSH they are the platform's.
const notifications: NotificationsAPI = {
  async notifyAgentCompletion(payload?: NotificationPayload) {
    if ((await Notifications.permission()) !== "granted") return false;
    return Notifications.show({
      id: payload?.tag ?? payload?.sessionId ?? "agent-completion",
      title: payload?.title ?? "OpenChamber",
      body: payload?.body ?? null,
    });
  },
  canNotify: async () => (await Notifications.permission()) === "granted",
};

/**
 * Gives packages/ui the platform APIs React's app gets from RuntimeAPIProvider: packages/web's own (git, files, settings, source control, trackers, terminal, permissions, push, client auth), whose server requests the route bridge carries, with NSH's notifications in place of the browser's and no desktop-only clipboard or theme-file picker. The runtime says `web` because packages/ui branches on it to reach the server over HTTP, which is what NSH does; its label tells NSH apart.
 */
export function bridgeRuntimeAPIs(): RuntimeAPIs {
  const web = createWebAPIs();
  const apis: RuntimeAPIs = {
    ...web,
    clipboard: undefined,
    themeFiles: undefined,
    runtime: { platform: "web", isDesktop: false, isVSCode: false, label: "nsh" },
    notifications,
  };
  registerRuntimeAPIs(apis);
  provideToEveryHook(provide(RuntimeAPIContext, () => apis));
  return apis;
}
