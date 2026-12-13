import { Notifications, Picker, platform } from "nsh";
import { createWebAPIs } from "@web/api";

import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { NotificationPayload, NotificationsAPI, RuntimeAPIs } from "@/lib/api/types";
import { provide, provideToEveryHook } from "./hooks/use-hook";

const THEME_PACKAGE_MAX_BYTES = 48 * 1024 * 1024;
const THEME_TEXT_MAX_BYTES = 512 * 1024;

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

const themeFiles: NonNullable<RuntimeAPIs["themeFiles"]> = {
  async pick() {
    const [picked] = await Picker.pickFiles({
      multiple: false,
      filters: [{ name: "Themes", extensions: ["json", "jsonc", "octheme"] }],
      maxSize: THEME_PACKAGE_MAX_BYTES,
    });
    if (!picked) return { status: "picked", file: null };
    const { name, size, file } = picked;
    if (name.toLowerCase().endsWith(".octheme")) {
      if (!file) return { status: "picked", file: { name, size } };
      return { status: "picked", file: { name, size, bytes: new Uint8Array(await file.arrayBuffer()) } };
    }
    if (!file || size > THEME_TEXT_MAX_BYTES) return { status: "picked", file: { name, size, text: "" } };
    return { status: "picked", file: { name, size, text: await file.text() } };
  },
};

const phone = platform.os === "ios" || platform.os === "android";

export function bridgeRuntimeAPIs(): RuntimeAPIs {
  const web = createWebAPIs();
  const apis: RuntimeAPIs = {
    ...web,
    files: { ...web.files, downloadFile: undefined },
    clipboard: undefined,
    themeFiles,
    runtime: { platform: "web", isDesktop: false, isVSCode: false, label: phone ? "nsh-mobile" : "nsh-desktop" },
    notifications,
  };
  registerRuntimeAPIs(apis);
  provideToEveryHook(provide(RuntimeAPIContext, () => apis));
  return apis;
}
