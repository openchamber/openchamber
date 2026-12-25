import { effect, untracked } from "nsh";

import { shouldShowOpenCodeUpdateToast } from "@/components/update/openCodeUpdateDedup";
import type { OpenCodeUpgradeStatus } from "@/components/update/openCodeUpgrade";
import { updateDesktopSettings } from "@/lib/persistence";
import { getRuntimeKey, subscribeRuntimeEndpointChanged, subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";

import { locale, t } from "../lib/i18n";
import { select } from "../state/bind";
import { Icon } from "./icon";
import { Spinner } from "./spinner";
import { toast, toasterOf } from "./toast";

const UPDATE_TOAST_ID = "opencode-update-available";
const UPGRADE_TOAST_ID = "opencode-upgrade-progress";
const INITIAL_CHECK_DELAY_MS = 5_000;
const CHECK_RETRY_DELAYS_MS = [10_000, 60_000];
const DISMISSED_VERSION_KEY = "opencode-update-toast-dismissed-version";

export type OpenCodeUpdateToastProps = {
  fetchOpenCodeUpgradeStatus?: () => Promise<OpenCodeUpgradeStatus>;
  runOpenCodeUpgrade?: (fallbackError: string) => Promise<string | null>;
  reloadOpenCodeConfiguration?: (options: { message: string; scopes: ["all"] }) => Promise<void>;
  subscribeOpenCodeUpdateAvailable?: (listener: (version: string) => void) => () => void;
};

const notificationsEnabled = () => useUIStore.getState().showOpenCodeUpdateNotifications;

export function OpenCodeUpdateToast(props: OpenCodeUpdateToastProps) {
  const enabled = select(useUIStore, (state) => state.showOpenCodeUpdateNotifications);
  const seenVersions = new Set<string>();
  let availableOffer: { skip: () => void } | undefined;
  let upgrading = false;

  const dismissAvailable = () => {
    availableOffer = undefined;
    toast.dismiss(UPDATE_TOAST_ID);
  };

  const saveClosingOffer = () => {
    if (availableOffer && toasterOf().shown().some(({ id, status }) => id === UPDATE_TOAST_ID && status === "ending")) {
      availableOffer.skip();
    }
  };

  const reloadOpenCode = () => {
    toast.dismiss(UPGRADE_TOAST_ID);
    void props.reloadOpenCodeConfiguration?.({
      message: t("opencodeUpdate.toast.reload.message"),
      scopes: ["all"],
    }).catch(() => undefined);
  };

  const upgrade = async () => {
    if (upgrading) return;
    upgrading = true;
    dismissAvailable();
    toast.message(t("opencodeUpdate.toast.upgrading.title"), {
      id: UPGRADE_TOAST_ID,
      description: t("opencodeUpdate.toast.upgrading.description"),
      duration: Infinity,
      icon: <Spinner class="size-4 text-muted-foreground" />,
    });

    const fallback = t("opencodeUpdate.toast.failed.description");
    try {
      if (!props.runOpenCodeUpgrade) throw new Error(fallback);
      const version = await props.runOpenCodeUpgrade(fallback);
      toast.success(t("opencodeUpdate.toast.updated.title"), {
        id: UPGRADE_TOAST_ID,
        description: version
          ? t("opencodeUpdate.toast.updated.descriptionWithVersion", { version })
          : t("opencodeUpdate.toast.updated.description"),
        duration: Infinity,
        icon: <Icon name="check" class="size-4 text-status-success" />,
        action: { label: t("opencodeUpdate.toast.actions.reload"), onClick: reloadOpenCode },
      });
    } catch (error) {
      toast.error(t("opencodeUpdate.toast.failed.title"), {
        id: UPGRADE_TOAST_ID,
        description: error instanceof Error ? error.message : fallback,
        duration: Infinity,
      });
    } finally {
      upgrading = false;
    }
  };

  // React's web app mirrors the instance setting into this key on every settings load
  // (lib/persistence.ts, persistToLocalStorage), so a dismissal made in any client stays honoured. NSH
  // reads desktop settings only inside its settings pages, so a fresh NSH storage had no value here and
  // offered an update the instance had already dismissed. Read the instance setting when the local key
  // is empty, and keep the mirror for the next load. A window whose settings never answer stays silent:
  // React only ever offers an update once the instance has told it the version was not dismissed.
  const updateDismissal = async (current: () => boolean): Promise<{ known: boolean; version: string | null }> => {
    const storage = getDeferredSafeStorage();
    const local = storage.getItem(DISMISSED_VERSION_KEY);
    if (local) return { known: true, version: local };
    // the instance settings endpoint hands every client the same openCodeUpdateToastDismissedVersion
    for (let attempt = 0; attempt < 5 && current(); attempt++) {
      const settings = await fetch("/api/config/settings", { headers: { Accept: "application/json" } })
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null);
      if (!current()) break;
      if (settings) {
        const read = (node: unknown, depth: number): string => {
          if (!node || typeof node !== "object" || depth > 4) return "";
          const record = node as Record<string, unknown>;
          const value = record.openCodeUpdateToastDismissedVersion;
          if (typeof value === "string") return value.trim();
          for (const nested of Object.values(record)) {
            const found = read(nested, depth + 1);
            if (found) return found;
          }
          return "";
        };
        const mirror = read(settings, 0);
        if (mirror) storage.setItem(DISMISSED_VERSION_KEY, mirror);
        return { known: true, version: mirror || null };
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    return { known: false, version: null };
  };

  const showAvailable = async (version: string, supported: boolean, current: () => boolean) => {
    if (!notificationsEnabled()) {
      dismissAvailable();
      return;
    }
    const storage = getDeferredSafeStorage();
    const dismissal = await updateDismissal(current);
    if (!dismissal.known || !current()) return;
    if (!shouldShowOpenCodeUpdateToast({ version, seenVersions, dismissedVersion: dismissal.version })) return;
    seenVersions.add(version);

    saveClosingOffer();
    const offer = {
      skip: () => {
        if (availableOffer !== offer) return;
        availableOffer = undefined;
        if (!notificationsEnabled()) return;
        storage.setItem(DISMISSED_VERSION_KEY, version);
        void updateDesktopSettings({ openCodeUpdateToastDismissedVersion: version });
      },
    };
    availableOffer = offer;
    toast.info(t("opencodeUpdate.toast.available.title"), {
      id: UPDATE_TOAST_ID,
      description: supported
        ? t("opencodeUpdate.toast.available.description", { version })
        : t("opencodeUpdate.toast.available.manualDescription", { version }),
      action: supported ? {
        label: t("opencodeUpdate.toast.actions.update"),
        onClick: () => {
          if (availableOffer === offer && notificationsEnabled()) void upgrade();
        },
      } : undefined,
      duration: Infinity,
      onDismiss: offer.skip,
    });
  };

  effect(() => {
    const notificationsOn = enabled();
    const checkLocale = locale();
    const fetchStatus = props.fetchOpenCodeUpgradeStatus;
    const subscribeUpdate = props.subscribeOpenCodeUpdateAvailable;
    if (!notificationsOn) untracked(dismissAvailable);

    let cancelled = false;
    let generation = 0;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const clearTimers = () => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
    const schedule = (delay: number, callback: () => void) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        callback();
      }, delay);
      timers.add(timer);
    };

    const checkForUpdate = async (attempt: number, runtimeKey = getRuntimeKey()) => {
      if (!fetchStatus) return;
      const requestedGeneration = generation;
      const current = () => !cancelled && generation === requestedGeneration && runtimeKey === getRuntimeKey()
        && locale() === checkLocale;
      const retry = () => {
        const delay = CHECK_RETRY_DELAYS_MS[attempt];
        if (current() && delay !== undefined) schedule(delay, () => void checkForUpdate(attempt + 1, runtimeKey));
      };
      try {
        const status = await fetchStatus();
        if (!current()) return;
        if (status.availableVersion) await showAvailable(status.availableVersion, status.supported, current);
        if (status.latestVersionLookupFailed) retry();
      } catch {
        retry();
      }
    };

    if (notificationsOn && fetchStatus) schedule(INITIAL_CHECK_DELAY_MS, () => void checkForUpdate(0));
    const unsubscribeBeforeRuntime = subscribeRuntimeEndpointWillChange(saveClosingOffer);
    const unsubscribeRuntime = subscribeRuntimeEndpointChanged(({ runtimeKey }) => {
      generation += 1;
      clearTimers();
      seenVersions.clear();
      dismissAvailable();
      if (notificationsEnabled()) void checkForUpdate(0, runtimeKey);
    });
    const unsubscribeUpdate = subscribeUpdate?.((version) => {
      if (version) void checkForUpdate(0);
    });
    return () => {
      cancelled = true;
      clearTimers();
      unsubscribeBeforeRuntime();
      unsubscribeRuntime();
      unsubscribeUpdate?.();
    };
  });

  return null;
}
