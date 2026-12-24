import * as React from "react";

import { CatalogExtensionsSection } from "@/components/sections/integrations/CatalogExtensionsSection";
import { CATALOG_EXTENSIONS, getCatalogExtensionState } from "@/components/sections/integrations/catalogExtensions";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider } from "@/lib/i18n";

import { catalogExtensionGuests, catalogExtensionsSectionStates } from "../../../src/ui/catalog-extensions-section.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const originalFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input, init) => {
  const target = String(input instanceof Request ? input.url : input);
  if (target.includes("/api/guests")) return Response.json({ guests: catalogExtensionGuests });
  return originalFetch(input, init);
};

const PRIMARY_KEY = {
  "not-installed": "install",
  "update-available": "update",
  paused: "enable",
  "needs-approval": "manage",
  blocked: "manage",
  installed: null,
} as const;

let removingState: string | null = null;

function tagSections(root: HTMLElement) {
  for (const state of catalogExtensionsSectionStates) {
    const section = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    section?.setAttribute("data-testid", state.id);
    for (const definition of CATALOG_EXTENSIONS) {
      const cardID = `${state.id}-${definition.guestId}`;
      const card = section?.querySelector(`[data-settings-item="integrations.extensions.${definition.guestId}"]`);
      if (!card) continue;
      card.setAttribute("data-testid", cardID);
      const [trigger, ...buttons] = [...card.querySelectorAll("button")];
      trigger?.setAttribute("data-testid", `${cardID}-trigger`);
      const kind = getCatalogExtensionState(catalogExtensionGuests, definition).kind;
      const primary = PRIMARY_KEY[kind];
      const names = [...(primary ? [primary] : []), "docs", ...(kind === "not-installed" ? [] : ["remove"])];
      buttons.forEach((button, index) => {
        const name = names[index];
        if (name) button.setAttribute("data-testid", `${cardID}-${name}`);
      });
    }
  }
}

function tagRemoveDialog() {
  const dialog = document.querySelector('[role="dialog"]:not([data-testid])');
  if (!dialog || !removingState) return;
  dialog.setAttribute("data-testid", `${removingState}-remove-dialog`);
  const [cancel, confirm] = [...dialog.querySelectorAll("button")].filter((button) => button.textContent?.trim());
  cancel?.setAttribute("data-testid", `${removingState}-remove-cancel`);
  confirm?.setAttribute("data-testid", `${removingState}-remove-confirm`);
}

function RemoveDialogTagger() {
  React.useLayoutEffect(() => {
    const remember = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest("[data-testid$='-remove']") : null;
      const testID = target?.getAttribute("data-testid");
      const state = catalogExtensionsSectionStates.find(({ id }) => testID?.startsWith(`${id}-`));
      if (state) removingState = state.id;
    };
    document.addEventListener("click", remember, true);
    const observer = new MutationObserver(tagRemoveDialog);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("click", remember, true);
      observer.disconnect();
    };
  }, []);
  return null;
}

export function CatalogExtensionsSectionFixture() {
  React.useLayoutEffect(() => {
    useGuestsStore.setState({ guests: catalogExtensionGuests, status: "ready" });
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagSections} />
        <RemoveDialogTagger />
        <PortalsInFixture />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {catalogExtensionsSectionStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <CatalogExtensionsSection />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
