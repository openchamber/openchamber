import { useState } from "react";

import { ExtensionsPage } from "@/components/sections/extensions/ExtensionsPage";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";

import { EXTENSIONS_GUESTS, EXTENSIONS_UNREADABLE, extensionsPageStates } from "../../../src/ui/extensions-page.states";
import { Tag, Tagger } from "./tag";

const HELD = ["/api/guests", "/api/git/identities", "/api/git/global-identity"];

function installEnvironment() {
  const pageFetch = window.fetch.bind(window);
  Object.assign(window, {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(new Request(input).url).pathname;
      return HELD.some((held) => path.startsWith(held)) ? new Promise<Response>(() => {}) : pageFetch(input, init);
    },
  });
  useGuestsStore.setState({ status: "ready", guests: EXTENSIONS_GUESTS, unreadable: EXTENSIONS_UNREADABLE, opencodePlugins: null, failure: null, runtimeKey: getRuntimeKey() });
  return null;
}

const tagParts = (root: HTMLElement) => {
  for (const { id } of extensionsPageStates) {
    const unit = root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!unit) continue;
    const tag = (element: Element | null | undefined, part: string) => {
      if (element && element.getAttribute("data-testid") !== `${id}-${part}`) element.setAttribute("data-testid", `${id}-${part}`);
    };
    tag(unit.querySelector('[data-settings-item="extensions.browse"]'), "browse");
    tag(unit.querySelector('[data-settings-item="extensions.updates.check"]'), "check-updates");
    const grid = unit.querySelector(".grid");
    if (!grid) {
      tag(unit.firstElementChild, "detail");
      continue;
    }
    tag(grid, "grid");
    tag(grid?.querySelector('[data-settings-item="extensions.add"]'), "add");
    const cards = [...(grid?.children ?? [])].slice(1);
    cards.forEach((card, index) => {
      const guest = EXTENSIONS_GUESTS[index];
      tag(card, guest ? `card-${guest.id}` : `unreadable-${index - EXTENSIONS_GUESTS.length}`);
    });
  }
};

export function ExtensionsPageFixture() {
  useState(installEnvironment);
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagParts} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {extensionsPageStates.map(({ id, width, direction }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, containerType: "inline-size" }}>
              <Tag id={id}>
                <div>
                  <ExtensionsPage />
                </div>
              </Tag>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
