import { useState } from "react";

import { DesktopNetworkSettings } from "@/components/sections/openchamber/DesktopNetworkSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import {
  DESKTOP_API_BASE_URL,
  DESKTOP_LAN_ADDRESS,
  desktopNetworkSettingsStates,
  networkSettingsForCase,
} from "../../../src/ui/desktop-network-settings.states";
import { Tag, Tagger } from "./tag";

const SETTINGS_PATH = "/api/config/settings";

function installDesktopShell() {
  const pageFetch = window.fetch.bind(window);
  const settings = networkSettingsForCase(new URLSearchParams(location.search).get("case"));
  Object.assign(window, {
    __OPENCHAMBER_ELECTRON__: { runtime: "electron" },
    __OPENCHAMBER_API_BASE_URL__: DESKTOP_API_BASE_URL,
    __OPENCHAMBER_LOCAL_ORIGIN__: DESKTOP_API_BASE_URL,
    __OPENCHAMBER_DESKTOP__: {
      invoke: async (command: string) => {
        if (command === "desktop_get_lan_address") return DESKTOP_LAN_ADDRESS;
        if (command === "desktop_restart") return new Promise<never>(() => undefined);
        return null;
      },
    },
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new Request(input).url;
      if (!url.includes(SETTINGS_PATH)) return pageFetch(input, init);
      if ((init?.method ?? (input instanceof Request ? input.method : "GET")) !== "GET") {
        return Promise.resolve(Response.json(settings));
      }
      return Promise.resolve(settings ? Response.json(settings) : new Response(null, { status: 503 }));
    },
  });
}

const tagParts = (root: HTMLElement) => {
  for (const { id } of desktopNetworkSettingsStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    const field = unit.querySelector('[data-settings-item="sessions.desktop-ui-password"]');
    tag(field, "password-field");
    tag(field?.querySelector('[data-slot="input"]'), "password");
    const fieldButtons = field?.querySelectorAll("button") ?? [];
    tag([...fieldButtons].find((button) => !button.closest('[data-slot="tooltip-trigger"]') && button.textContent?.trim()), "remove-password");
    const lan = unit.querySelector('[data-settings-item="sessions.desktop-lan-access"]');
    tag(lan?.querySelector('[role="button"][aria-pressed]') ?? lan, "lan-access");
    const warnings = [...(lan?.querySelectorAll("span.block") ?? [])];
    if (warnings.length === 1 && warnings[0]?.className === "block") tag(warnings[0], "enterprise-blocked");
    else {
      tag(warnings[0], "warning");
      tag(warnings[1], "password-required");
    }
    const hint = [...unit.querySelectorAll("p")].find((paragraph) => paragraph.querySelector(".font-mono"));
    tag(hint, "lan-url");
    const buttons = [...unit.querySelectorAll("button")];
    tag(buttons.at(-1), "save");
    const error = [...unit.querySelectorAll("p")].find((paragraph) => paragraph.className.includes("status-error"));
    tag(error, "error");
  }
};

export function DesktopNetworkSettingsFixture() {
  useState(installDesktopShell);
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {desktopNetworkSettingsStates.map(({ id, width, direction }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <Tag id={id}>
                <DesktopNetworkSettings />
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
