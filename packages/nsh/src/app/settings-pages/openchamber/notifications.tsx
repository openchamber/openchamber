import { platform } from "nsh";
import type { Accessor } from "nsh";

import { usePushDeliveryLocalOnly } from "@/hooks/usePushDeliveryLocalOnly";
import { useJevBlockedByEnterprise } from "@/stores/useEnterprisePolicyStore";

import { appPage } from "../../../host/page";
import { useHook } from "../../../state/hooks/use-hook";
import type { NotificationRuntime, NotificationSettingsProps } from "../../../ui/notification-settings";
import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";
import { browserPush } from "./browser-push";

function notificationRuntime(): NotificationRuntime {
  if (platform.os === "web") return "browser";
  return platform.idiom === "phone" || platform.idiom === "pad" ? "native" : "desktop";
}

export function notificationsData(): Accessor<OpenChamberChildSettings> {
  const runtime = notificationRuntime();
  const native = runtime === "native";
  const jevBlocked = useHook(() => useJevBlockedByEnterprise());
  const pushLocalOnly = useHook(() => usePushDeliveryLocalOnly(native));
  const notifications: NotificationSettingsProps = {
    runtime,
    get jevBlocked() { return jevBlocked(); },
    get pushLocalOnly() { return native ? pushLocalOnly() : null; },
  };
  if (runtime === "browser") {
    notifications.notificationPermission = appPage().Notification?.permission;
    notifications.requestNotificationPermission = async () => await appPage().Notification?.requestPermission() ?? "denied";
    notifications.browserPush = browserPush();
  }
  const settings = { notifications };
  return () => settings;
}
