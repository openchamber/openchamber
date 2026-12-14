import { useEffect, useRef, useState } from "react";

import { DesktopServerSection } from "@/components/sections/openchamber/DesktopServerSettings";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { desktopServerSettingsStates } from "../../../src/ui/desktop-server-settings.states";
import type { DesktopServerSettingsState } from "../../../src/ui/desktop-server-settings.states";
import { Tagger } from "./tag";

const tag = (element: Element | null | undefined, testID: string) => {
  if (element && element.getAttribute("data-testid") !== testID) element.setAttribute("data-testid", testID);
};

const tagAll = (root: HTMLElement) => {
  for (const state of desktopServerSettingsStates) {
    const frame = root.querySelector<HTMLElement>(`[data-testid="${state.id}-frame"]`);
    const section = frame?.firstElementChild;
    if (!frame || !section) continue;
    tag(section, state.id);
    const status = section.querySelector('[role="status"]');
    tag(status, `${state.id}-status`);
    tag(status?.querySelector("span[aria-hidden]"), `${state.id}-dot`);
    tag(status?.querySelector(":scope > span:last-child"), `${state.id}-status-text`);
    const buttons = [...section.querySelectorAll("button")].filter((button) => button.closest(".flex-wrap"));
    tag(buttons[buttons.length - 2], `${state.id}-restart`);
    tag(buttons[buttons.length - 1], `${state.id}-quit`);
    tag(section.querySelector("p.typography-micro"), `${state.id}-error`);
    tag(section.querySelector('[data-settings-item="sessions.desktop-keep-working"]'), `${state.id}-keep-working`);
  }
};

export function DesktopServerSectionFixture() {
  const query = new URLSearchParams(location.search);
  const pending = query.get("case") === "desktop-server-settings-restarting";
  const actions = pending ? "pending" : query.get("actions");
  const finish = useRef<(() => void) | undefined>(undefined);
  const keep = useRef<boolean | undefined>(undefined);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const replacements = {
      __OPENCHAMBER_SERVER_SERVICE__: Boolean(actions),
      __OPENCHAMBER_LOCAL_ORIGIN__: location.origin,
      __OPENCHAMBER_ELECTRON__: actions ? { runtime: "electron" } : undefined,
      __OPENCHAMBER_DESKTOP__: actions ? {
        invoke: async (command: string, args: { enabled?: boolean }) => {
          if (command === "desktop_server_restart") {
            if (actions === "pending") await new Promise<void>((resolve) => { finish.current = resolve; });
            return actions !== "fail";
          }
          if (command === "desktop_server_set_keep_running") {
            if (actions === "fail") return null;
            keep.current = args.enabled;
            return {};
          }
          return null;
        },
      } : undefined,
    };
    const previous = Object.entries(replacements).map(([key, value]) => {
      const descriptor = Object.getOwnPropertyDescriptor(window, key);
      Object.defineProperty(window, key, { configurable: true, value });
      return [key, descriptor] as const;
    });
    setReady(true);
    return () => {
      for (const [key, descriptor] of previous) {
        if (descriptor) Object.defineProperty(window, key, descriptor);
        else Reflect.deleteProperty(window, key);
      }
    };
  }, [actions]);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {ready ? desktopServerSettingsStates.filter(({ id }) => !pending || id === "desktop-server-settings-running").map((state) => (
            <Frame key={state.id} state={state} consumeKeep={() => {
              const value = keep.current;
              keep.current = undefined;
              return value;
            }} finish={pending ? () => finish.current?.() : undefined} />
          )) : null}
          <Tagger apply={tagAll} />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}

function Frame({ state, consumeKeep, finish }: { state: DesktopServerSettingsState; consumeKeep: () => boolean | undefined; finish?: () => void }) {
  const [status, setStatus] = useState(state.status);
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <DesktopServerSection
        service={{ status, loaded: state.loaded, refresh: async () => {
          const value = consumeKeep();
          if (value !== undefined) setStatus((current) => current ? { ...current, keepRunning: value } : null);
        } }}
        launchAtLogin={<span data-testid={`${state.id}-launch-at-login`}>Launch at login</span>}
      />
      {finish ? <Button data-testid={`${state.id}-resolve`} size="xs" onClick={finish}>Finish restart</Button> : null}
    </div>
  );
}
