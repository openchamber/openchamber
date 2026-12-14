import React, { useState } from "react";

import { SpaceAccessDialog } from "@/components/session/spaces/SpaceAccessDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useSpacesStore } from "@/lib/spaces/spaces-store";

import {
  ACCESS_FRAME,
  accessCatalog,
  accessCustom,
  accessEntry,
  accessJournal,
  accessLogins,
  SPACE_PROJECT,
} from "../../../src/ui/space-access-dialog.states";

const jsonResponse = (text: string) => new Response(text, { status: 200, headers: { "content-type": "application/json" } });

function installState() {
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
    if (!url.pathname.startsWith("/api/openchamber/spaces")) return original(input, init);
    if (url.pathname.endsWith("/logins")) return jsonResponse(JSON.stringify({ logins: accessLogins }));
    if (url.pathname.endsWith("/journal")) return jsonResponse(JSON.stringify(accessJournal));
    if (url.pathname.endsWith("/custom-providers")) return jsonResponse(JSON.stringify({ providers: accessCustom }));
    if (url.pathname.endsWith("/catalog-providers")) return jsonResponse(JSON.stringify({ providers: accessCatalog }));
    return new Promise<Response>(() => undefined);
  };
  useSpacesStore.setState({
    journey: new Map([[accessEntry.id, accessEntry]]),
    accessDialog: { spaceId: accessEntry.id, providerId: null },
    catalogProviders: new Map([[SPACE_PROJECT, accessCatalog]]),
    customProviders: new Map([[SPACE_PROJECT, accessCustom]]),
  });
}

const set = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

function tag(popup: HTMLElement) {
  set(popup, "access");
  set(popup.querySelector('[data-slot="dialog-title"]'), "access-title");
  const byText = (text: string, scope: ParentNode = popup) => Array.from(scope.querySelectorAll("button")).find((button) => button.textContent?.trim() === text);
  set(byText("Close"), "access-close");
  const body = popup.querySelector(".space-y-5");
  set(body, "access-body");
  set(body?.firstElementChild, "access-intro");
  const sections = Array.from(body?.querySelectorAll(":scope > section") ?? []);
  set(sections[0], "access-models");
  set(sections[1], "access-network-section");
  set(sections[2], "access-blocked-section");
  for (const row of Array.from(sections[0]?.querySelectorAll(".space-y-1\\.5") ?? [])) {
    const name = row.querySelector(".typography-ui-label")?.textContent ?? "";
    const provider = ["Anthropic", "OpenAI", "GitHub Copilot", "Local LLM"].indexOf(name);
    const id = ["anthropic", "openai", "github-copilot", "local-llm"][provider];
    if (!id) continue;
    set(row, `access-model-${id}`);
    set(row.querySelector(".typography-ui-label"), `access-model-${id}-name`);
    set(row.querySelector(".typography-meta > span"), `access-model-${id}-state`);
    set(row.firstElementChild?.querySelector(":scope > button"), `access-model-${id}-open`);
    set(row.querySelector(".ps-3"), `access-model-${id}-form`);
  }
  const network = sections[1]?.querySelector(".space-y-1\\.5");
  set(network, "access-network");
  for (const chip of Array.from(network?.querySelectorAll("span.font-mono") ?? [])) set(chip, `access-domain-${chip.textContent ?? ""}`);
  set(network?.querySelector("input"), "access-domain-input");
  set(network ? byText("Allow", network) : null, "access-domain-open");
  set(sections[2] ? byText("Refresh", sections[2]) : null, "access-blocked-refresh");
  const blocked = sections[2]?.querySelector(".space-y-2");
  set(blocked, "access-blocked");
  set(blocked?.firstElementChild, "access-blocked-summary");
}

function Opened() {
  React.useLayoutEffect(() => {
    const observer = new MutationObserver(() => {
      const popup = document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
      if (popup) tag(popup);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
  return <SpaceAccessDialog />;
}

export function SpaceAccessDialogFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useState(() => {
    installState();
    return true;
  });
  return (
    <div ref={setFrame} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...ACCESS_FRAME }}>
      {frame ? (
        <I18nProvider>
          <TooltipProvider>
            <OverlayContainerContext.Provider value={frame}>
              <Opened />
            </OverlayContainerContext.Provider>
          </TooltipProvider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
