import { effect, untracked } from "nsh";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";

import { locale, t } from "../lib/i18n";
import { Icon } from "./icon";
import { toast, toasterOf } from "./toast";

export type MobileAppUpdateToastProps = {
  clientPlatform?: "ios" | "android" | "vscode" | "desktop" | "web";
  available?: boolean;
  runtimeType?: "desktop" | "web" | "vscode" | "mobile" | null;
  version?: string;
  downloadUrl?: string;
  openExternalUrl?: (url: string) => Promise<boolean>;
};

const TOAST_ID = "mobile-app-update-available";
const DISMISSED_VERSION_KEY = "mobile-app-update-toast-dismissed-version";

export function MobileAppUpdateToast(props: MobileAppUpdateToastProps = {}) {
  const seenVersions = new Set<string>();
  const toaster = toasterOf();
  effect(() => {
    const ending = toaster.shown().some((entry) => entry.id === TOAST_ID && entry.status === "ending");
    if (ending) untracked(() => toaster.contents()[TOAST_ID]?.onDismiss?.());
  });

  effect(() => {
    const { clientPlatform, runtimeType, available, version, downloadUrl } = props;
    locale();
    untracked(() => {
      if (clientPlatform !== "android" || runtimeType !== "mobile" || !available || !version || !downloadUrl) {
        toast.dismiss(TOAST_ID);
        return;
      }

      const storage = getDeferredSafeStorage();
      if (storage.getItem(DISMISSED_VERSION_KEY) === version || seenVersions.has(version)) return;
      seenVersions.add(version);

      let downloadRequested = false;
      let dismissalHandled = false;
      toast.info(t("mobileUpdate.toast.available.title"), {
        id: TOAST_ID,
        description: t("mobileUpdate.toast.available.description", { version }),
        duration: Infinity,
        icon: <Icon name="download" class="size-4 text-muted-foreground" />,
        action: {
          label: t("mobileUpdate.toast.actions.download"),
          onClick: () => {
            if (downloadRequested) return;
            downloadRequested = true;
            void props.openExternalUrl?.(downloadUrl);
          },
        },
        onDismiss: () => {
          if (dismissalHandled) return;
          dismissalHandled = true;
          if (!downloadRequested && props.available && props.version === version) {
            storage.setItem(DISMISSED_VERSION_KEY, version);
          }
        },
      });
    });
  });
  return null;
}
