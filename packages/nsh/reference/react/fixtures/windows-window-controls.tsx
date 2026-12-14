import { useLayoutEffect, useState } from "react";

import { WindowsWindowControls } from "@/components/desktop/WindowsWindowControls";
import { getDesktopWindowControlsOrder } from "@/lib/desktop";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { useUIStore } from "@/stores/useUIStore";

import { windowsWindowControlsStates } from "../../../src/ui/windows-window-controls.states";
import type { WindowsWindowControlsState } from "../../../src/ui/windows-window-controls.states";
import { Tagger } from "./tag";

function tagControls(root: HTMLElement) {
  for (const { id, props } of windowsWindowControlsStates) {
    const controls = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!controls) continue;
    controls.setAttribute("data-testid", id);
    getDesktopWindowControlsOrder(props.position ?? "right").forEach((action, index) => {
      const button = controls.children[index];
      button?.setAttribute("data-testid", `${id}-${action}`);
      button?.querySelector(":scope > span")?.setAttribute("data-testid", `${id}-${action}-dot`);
      button?.querySelector("svg")?.setAttribute("data-testid", `${id}-${action}-icon`);
    });
  }
}

function Fixture({ style }: { style: WindowsWindowControlsState["style"] }) {
  const [ready, setReady] = useState(false);
  const external = new URLSearchParams(location.search).get("state") === "external-maximize" || location.hash === "#external-maximize";
  const frames = windowsWindowControlsStates.filter((state) => state.style === style);
  useLayoutEffect(() => {
    const previousStyle = useUIStore.getState().desktopWindowControlsStyle;
    const { locale, dictionary } = useI18nStore.getState();
    const bridge = Object.getOwnPropertyDescriptor(window, "__OPENCHAMBER_DESKTOP__");
    const visible = windowsWindowControlsStates.filter((state) => state.style === style && state.props.visible);
    const maximized = new Map(visible.map(({ id, props }) => [id, props.isMaximized ?? false]));
    let currentFrame = "";
    let next = 0;
    const selectFrame = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const frame = event.target.closest("[data-window-controls-frame]");
      currentFrame = frame?.getAttribute("data-window-controls-frame") ?? "";
    };

    document.addEventListener("click", selectFrame, true);
    Object.defineProperty(window, "__OPENCHAMBER_DESKTOP__", {
      configurable: true,
      value: {
        async invoke(command: string) {
          if (command === "desktop_get_current_window_state") {
            const frame = visible[next++ % visible.length];
            return { maximized: frame ? maximized.get(frame.id) : false };
          }
          if (command === "desktop_toggle_current_window_maximized") {
            const value = !maximized.get(currentFrame);
            maximized.set(currentFrame, value);
            return { maximized: value };
          }
          return null;
        },
      },
    });
    useUIStore.setState({ desktopWindowControlsStyle: style });
    if (style === "traffic-lights") useI18nStore.setState({ locale: "ar", dictionary: arabic });
    setReady(true);

    return () => {
      document.removeEventListener("click", selectFrame, true);
      if (bridge) Object.defineProperty(window, "__OPENCHAMBER_DESKTOP__", bridge);
      else Reflect.deleteProperty(window, "__OPENCHAMBER_DESKTOP__");
      useUIStore.setState({ desktopWindowControlsStyle: previousStyle });
      useI18nStore.setState({ locale, dictionary });
    };
  }, [style]);

  return ready ? (
    <I18nProvider>
      <Tagger apply={tagControls} />
      <div dir="ltr" className="flex w-fit flex-col items-start gap-3 bg-background p-4 text-foreground">
        {frames.map(({ id, width, direction, props: { visible, position } }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} data-window-controls-frame={id} className="flex" style={{ width }}>
            <WindowsWindowControls visible={visible} position={position} />
          </div>
        ))}
        {external ? (
          <button type="button" data-testid="windows-window-controls-external-maximize" onClick={() => {
            window.dispatchEvent(new CustomEvent("openchamber:window-maximized-changed", { detail: { maximized: true } }));
          }}>
            Maximize from host
          </button>
        ) : null}
      </div>
    </I18nProvider>
  ) : null;
}

export function WindowsWindowControlsFixture() {
  return <Fixture style="classic" />;
}

export function WindowsWindowControlsTrafficFixture() {
  return <Fixture style="traffic-lights" />;
}
