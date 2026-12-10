import { Notifications } from "nsh";
import { createWebAPIs } from "@web/api";

import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { NotificationPayload, NotificationsAPI, RuntimeAPIs } from "@/lib/api/types";
import { provide, provideToEveryHook } from "./hooks/use-hook";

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
