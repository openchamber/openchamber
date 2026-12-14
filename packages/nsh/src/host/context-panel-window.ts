import { cleanup, effect, host, platform, untracked } from "nsh";
import type { JSX } from "nsh";
import { Application, currentWindow, focusedWindow, Window } from "nsh/desktop";

import { useUIStore } from "@/stores/useUIStore";
import { flushDeferredStorage } from "@/stores/utils/safeStorage";

import { t } from "../lib/i18n";
import { getRuntimeKey, isTransientRuntimeKey, subscribeRuntimeEndpointChanged } from "../state/runtime-switch";
import { localStorage } from "../state/storage";
import { toast } from "../ui/toast";
import { desktopWindowsAvailable as isAvailable } from "./desktop-windows";

const PANEL_ID = "context-panel";
const RESTORE_KEY = "openchamber.nsh.context-panel-window.v1";

export const contextPanelWindowAvailable = isAvailable && platform.idiom !== "phone" && host.params.layout !== "phone";
export const contextPanelWindow = () => Window.get(PANEL_ID);

export function createContextPanelWindow(render: (returnToOwner: () => void) => JSX.Element, restoreOwner?: () => void) {
  const owner = currentWindow();
  let mounted = true;
  let restoreChecked = false;
  let quitting = false;

  const keepDocked = () => {
    if (!quitting) localStorage.removeItem(RESTORE_KEY);
    flushDeferredStorage();
  };
  const close = () => {
    const window = contextPanelWindow();
    if (!window) return;
    keepDocked();
    window.close();
  };
  const bringBack = () => {
    close();
    owner.focus();
  };
  const open = () => {
    if (contextPanelWindow()) return;
    const runtime = getRuntimeKey();
    try {
      const window = Window.open(() => render(bringBack), {
        id: PANEL_ID,
        title: t("contextPanel.window.title"),
        frame: "default",
        titleBar: { style: "default" },
        defaultSize: { width: 1100, height: 720 },
        minSize: { width: 480, height: 360 },
        restoreBounds: true,
      });
      window.on("closePress", keepDocked);
      flushDeferredStorage();
      if (!isTransientRuntimeKey(runtime)) localStorage.setItem(RESTORE_KEY, runtime);
    } catch {
      toast.error(t("contextPanel.window.failed"));
    }
  };

  effect(() => {
    const runtime = getRuntimeKey();
    if (restoreChecked || isTransientRuntimeKey(runtime)) return;
    restoreChecked = true;
    if (localStorage.getItem(RESTORE_KEY) !== runtime) return;
    queueMicrotask(() => {
      if (!mounted || getRuntimeKey() !== runtime) return;
      restoreOwner?.();
      open();
    });
  });
  effect(() => subscribeRuntimeEndpointChanged(({ previousRuntimeKey, runtimeKey, previousApiBaseUrl, apiBaseUrl }) => {
    if (previousRuntimeKey !== runtimeKey || previousApiBaseUrl !== apiBaseUrl) close();
  }));
  effect(() => Application.on("quit", () => {
    quitting = true;
    flushDeferredStorage();
  }));
  effect(() => {
    if (!contextPanelWindow()) return;
    return useUIStore.subscribe((state, previous) => {
      if (state.contextPanelByDirectory !== previous.contextPanelByDirectory || state.contextSurfaceZones !== previous.contextSurfaceZones) {
        queueMicrotask(flushDeferredStorage);
      }
    });
  });
  cleanup(() => {
    mounted = false;
    untracked(() => {
      flushDeferredStorage();
      contextPanelWindow()?.close();
    });
  });

  return {
    open,
    bringBack,
    show: () => {
      const panel = contextPanelWindow();
      if (panel?.state()?.minimized) panel.restore();
      panel?.focus();
    },
  };
}

export function focusContextPanelOwner(focus: () => void) {
  if (!isAvailable) return focus;
  const owner = currentWindow();
  return () => {
    if (owner.main && focusedWindow()?.id === PANEL_ID) owner.focus();
    focus();
  };
}
