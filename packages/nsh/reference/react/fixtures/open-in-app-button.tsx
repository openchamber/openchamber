import * as React from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";

import { OpenInAppButton } from "@/components/desktop/OpenInAppButton";
import { DESKTOP_HEADER_QUIET_ICON_BUTTON_CLASS } from "@/components/layout/headerIconButtonClass";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";
import { OPEN_IN_SSH_APP_IDS } from "@/lib/openInApps";
import { useOpenInAppsStore } from "@/stores/useOpenInAppsStore";

import { french, resolveOpenInAppButtonFixture } from "../../../src/ui/open-in-app-button.states";

function requestedState() {
  return new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
}

export function OpenInAppButtonFixture() {
  const [state, setState] = React.useState(requestedState);
  React.useEffect(() => {
    const update = () => setState(requestedState());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return <Scene key={state} state={state} />;
}

function Scene({ state }: { state: string }) {
  const { frames, scene } = resolveOpenInAppButtonFixture(state);
  const [ready, setReady] = React.useState(false);

  React.useLayoutEffect(() => {
    const remote = "https://fixture.example.invalid";
    const injected = {
      __OPENCHAMBER_ELECTRON__: scene.runtime === "web" ? undefined : { runtime: "electron" },
      __OPENCHAMBER_LOCAL_ORIGIN__: location.origin,
      __OPENCHAMBER_API_BASE_URL__: scene.runtime === "ssh" ? remote : location.origin,
      __OPENCHAMBER_SSH_FORWARD_API_URL__: scene.runtime === "ssh" ? remote : undefined,
      __OPENCHAMBER_DESKTOP__: {
        invoke: async (command: string) => {
          if (command === "desktop_open_in_app" && scene.launchFallback) throw new Error("Launch failed");
          if (command === "desktop_open_in_app_over_ssh") {
            return scene.sshFailure
              ? { opened: false, reason: scene.sshFailure, settings: ["ProxyJump", "ProxyCommand"] }
              : { opened: true };
          }
          return undefined;
        },
      },
    };
    const previous = Object.getOwnPropertyDescriptors(window);
    Object.assign(window, injected);
    const appsBefore = useOpenInAppsStore.getState();
    const i18nBefore = useI18nStore.getState();

    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          if (scene.copyFails) throw new Error("Clipboard refused the write");
        },
      },
    });
    const execCommand = document.execCommand;
    if (scene.copyFails) document.execCommand = () => false;
    useI18nStore.setState({ locale: french, dictionary: dict });
    useOpenInAppsStore.setState({
      selectedAppId: scene.selectedAppId,
      availableApps: [...scene.availableApps],
      isCacheStale: scene.isCacheStale,
      isScanning: scene.isScanning === true,
      initialize: () => {},
      loadInstalledApps: async () => useOpenInAppsStore.setState({ isScanning: true }),
      selectApp: async (selectedAppId) => useOpenInAppsStore.setState({ selectedAppId }),
    });
    setReady(true);
    return () => {
      for (const key of Object.keys(injected)) {
        const descriptor = previous[key];
        if (descriptor) Object.defineProperty(window, key, descriptor);
        else Reflect.deleteProperty(window, key);
      }
      useOpenInAppsStore.setState(appsBefore);
      useI18nStore.setState(i18nBefore);
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else Reflect.deleteProperty(navigator, "clipboard");
      document.execCommand = execCommand;
    };
  }, [scene]);

  React.useLayoutEffect(() => {
    if (!ready) return;
    const appRows = scene.runtime === "ssh"
      ? scene.availableApps.filter((app) => OPEN_IN_SSH_APP_IDS.has(app.id))
      : scene.availableApps;
    const tag = () => {
      let menuOwner: string | undefined;
      for (const { id } of frames) {
        const frame = document.querySelector(`[data-testid="${id}-frame"]`);
        const button = frame?.querySelector("button");
        if (!button) continue;
        button.setAttribute("data-testid", id);
        if (frame?.querySelector("[data-popup-open]")) menuOwner = id;
        const description = button.getAttribute("aria-describedby");
        const tooltip = description ? document.getElementById(description) : null;
        tooltip?.setAttribute("data-testid", `${id}-tooltip`);
      }
      if (!menuOwner) return;
      const menu = document.querySelector('[data-slot="dropdown-menu-content"]');
      const rows = menu?.querySelectorAll('[role="menuitem"]');
      rows?.[0]?.setAttribute("data-testid", `${menuOwner}-copy`);
      for (const [index, app] of appRows.entries()) {
        rows?.[index + 1]?.setAttribute("data-testid", `${menuOwner}-app-${app.id}`);
      }
      if (scene.isCacheStale) rows?.[appRows.length + 1]?.setAttribute("data-testid", `${menuOwner}-refresh`);
      menu?.querySelector('[role="separator"]')?.setAttribute("data-testid", `${menuOwner}-separator`);
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, {
      subtree: true, childList: true, attributes: true, attributeFilter: ["aria-describedby", "data-popup-open"],
    });
    tag();
    if (scene.menuOpen) {
      const button = document.querySelector(`[data-testid="${frames[0]?.id}"]`);
      const bounds = button?.getBoundingClientRect();
      if (bounds) button?.dispatchEvent(new MouseEvent("contextmenu", {
        bubbles: true, cancelable: true, button: 2, clientX: bounds.x + bounds.width / 2, clientY: bounds.bottom,
      }));
    }
    return () => observer.disconnect();
  }, [ready, scene, frames]);

  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div className="flex flex-col items-start gap-3 p-4" style={{ width: 352, height: 360 }}>
          {frames.map(({ id, width, direction, directory }) => (
            <DirectionProvider key={id} direction={direction}>
              <div dir={direction} data-testid={`${id}-frame`} className="flex h-6" style={{ width }}>
                <OpenInAppButton directory={directory} buttonClassName={DESKTOP_HEADER_QUIET_ICON_BUTTON_CLASS} />
              </div>
            </DirectionProvider>
          ))}
        </div>
        {scene.notifications ? <Toaster /> : null}
      </TooltipProvider>
    </I18nProvider>
  );
}
