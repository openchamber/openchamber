import { cleanup, effect, host, signal, View } from "nsh";

import {
  isOpenCodeLatestVersionLookupFailed,
  isOpenCodeUpgradeSupported,
  resolveOpenCodeUpgradeStatusVersion,
} from "@/components/update/openCodeUpdateDedup";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";

import { showLocale, t } from "../../src/lib/i18n";
import { OpenCodeUpdateToast } from "../../src/ui/open-code-update-toast";
import {
  DISMISSED_KEY, FIXTURE_HEIGHT, FIXTURE_WIDTH, OFFER_ID, PROGRESS_ID, SERVER_ERROR, VERSION,
  selectUpdateToastState, statusCases,
} from "../../src/ui/open-code-update-toast.states";
import type { UpgradeStatusBody } from "../../src/ui/open-code-update-toast.states";
import { Toaster } from "../../src/ui/sonner";
import { toasterOf } from "../../src/ui/toast";
import { probe } from "../probe";

function readStatusCase(value: string): UpgradeStatusBody | undefined {
  switch (value) {
    case "retry": return statusCases.lookupFailed;
    case "up-to-date": return statusCases.upToDate;
    case "unmanaged": return statusCases.unmanaged;
    case "bridge-error": return statusCases.bridgeError;
    default: return undefined;
  }
}

export function OpenCodeUpdateToastFixture() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    if (String(input) === "/api/config/settings" && (!init?.method || init.method === "GET")) {
      return new Response("{}", { headers: { "content-type": "application/json" } });
    }
    return originalFetch(input, init);
  };
  cleanup(() => { globalThis.fetch = originalFetch; });
  const state = selectUpdateToastState(String(host.params.state ?? host.params.unit));
  const statusCase = readStatusCase(String(host.params.statusCase ?? ""));
  const clocked = host.params.initialCheck === "true";
  const ready = signal(state.locale === "en");
  if (state.locale !== "en") void showLocale(state.locale).then((loaded) => ready.set(loaded));

  useUIStore.setState({ showOpenCodeUpdateNotifications: state.enabled });
  const storage = getDeferredSafeStorage();
  if (state.dismissedVersion) storage.setItem(DISMISSED_KEY, state.dismissedVersion);
  else storage.removeItem(DISMISSED_KEY);

  host.on("update-toast.switch-runtime", () => {
    switchRuntimeEndpoint({ apiBaseUrl: "", runtimeKey: "fixture:other-runtime" });
  });

  let reads = 0;
  const fetchStatus = async () => {
    probe("check-status")();
    const body = reads++ === 0 ? statusCase ?? state.status : state.status;
    return {
      currentVersion: body.currentVersion ?? null,
      availableVersion: resolveOpenCodeUpgradeStatusVersion(body) || null,
      latestVersionLookupFailed: isOpenCodeLatestVersionLookupFailed(body),
      supported: isOpenCodeUpgradeSupported(body),
    };
  };
  const runUpgrade = async (fallback: string) => {
    probe(`upgrade:${fallback}`)();
    switch (state.outcome) {
      case "pending": return new Promise<never>(() => {});
      case "error": throw new Error(SERVER_ERROR);
      case "fallback-error": throw null;
      case "no-version": return null;
      case "version": return VERSION;
    }
  };
  const subscribe = (listener: (version: string) => void) => {
    if (clocked) return () => {};
    const timer = setTimeout(() => listener(VERSION), 0);
    return () => clearTimeout(timer);
  };

  if (state.startUpgrade) {
    const toaster = toasterOf();
    let started = false;
    effect(() => {
      const action = toaster.contents()[OFFER_ID]?.action;
      if (!started && action) {
        started = true;
        queueMicrotask(action.onClick);
      }
    });
  }

  cleanup(() => {
    if (state.dismissedVersion) storage.removeItem(DISMISSED_KEY);
  });

  return (
    <View testID="fixture" class="self-start items-center bg-background" style={{ width: FIXTURE_WIDTH, height: FIXTURE_HEIGHT }}>
      <View testID={`${state.id}-frame`} style={{ width: state.width, height: FIXTURE_HEIGHT, direction: state.direction }} />
      <If when={ready()}>
        <Toaster
          position="bottom-center"
          offset={state.width === 320 ? (FIXTURE_WIDTH - state.width) / 2 + 24 : undefined}
          rtl={state.direction === "rtl"}
          closeLabel={t("dialog.common.actions.close")}
          testIDs={{ [OFFER_ID]: `${state.id}-offer`, [PROGRESS_ID]: `${state.id}-progress` }}
        />
        <OpenCodeUpdateToast
          fetchOpenCodeUpgradeStatus={fetchStatus}
          runOpenCodeUpgrade={runUpgrade}
          reloadOpenCodeConfiguration={async ({ message, scopes }) => probe(`reload:${message}:${scopes.join(",")}`)()}
          subscribeOpenCodeUpdateAvailable={subscribe}
        />
      </If>
    </View>
  );
}
