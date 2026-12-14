import * as React from "react";

import { ThemeCatalogDialog } from "@/components/sections/openchamber/ThemeCatalogDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeSystemContext, type ThemeContextValue } from "@/contexts/theme-system-context";
import { I18nProvider } from "@/lib/i18n";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useUIStore } from "@/stores/useUIStore";

import { themeCatalogDialogState, themeCatalogResults, themePackageItemsOf } from "../../../src/ui/theme-catalog-dialog.states";

const query = new URLSearchParams(location.search);
const state = themeCatalogDialogState(query.get("state") ?? query.get("unit") ?? undefined);
const dark = query.get("scheme") === "dark";
const lightTheme = getDefaultTheme(false);
const darkTheme = getDefaultTheme(true);
const currentTheme = dark ? darkTheme : lightTheme;

const themeSystem: ThemeContextValue = {
  currentTheme,
  availableThemes: [lightTheme, darkTheme],
  customThemeIds: [],
  setTheme: () => {},
  customThemesLoading: false,
  reloadCustomThemes: async () => {},
  importTheme: async (definition) => {
    if (state.importOutcome === "fail" && definition.metadata.name === "Catppuccin Latte") throw new Error("save");
    return currentTheme;
  },
  deleteImportedTheme: async () => {},
  isSystemPreference: false,
  setSystemPreference: () => {},
  themeMode: dark ? "dark" : "light",
  setThemeMode: () => {},
  lightThemeId: lightTheme.metadata.id,
  darkThemeId: darkTheme.metadata.id,
  setLightThemePreference: () => {},
  setDarkThemePreference: () => {},
};

const never = () => new Promise<Response>(() => undefined);

function stubCatalog(original: typeof fetch): typeof fetch {
  return (request, init) => {
    const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
    if (path === "/api/config/themes/catalog/search") {
      if (state.search === "pending") return never();
      if (state.search === "error") return Promise.resolve(new Response("", { status: 502 }));
      return Promise.resolve(Response.json({ items: state.search === "empty" ? [] : themeCatalogResults }));
    }
    if (path === "/api/config/themes/catalog/package") {
      if (state.package === "pending") return never();
      if (state.package === "error") return Promise.resolve(new Response("", { status: 502 }));
      return Promise.resolve(Response.json({ items: themePackageItemsOf(state) }));
    }
    return original(request, init);
  };
}

function tagDialog(frame: HTMLElement) {
  const id = state.id;
  const popup = frame.querySelector('[data-slot="dialog-content"]') ?? frame.querySelector('[role="dialog"]');
  if (!popup) return;
  popup.setAttribute("data-testid", state.mobile ? `${id}-panel` : `${id}-popup`);
  popup.firstElementChild?.setAttribute("data-testid", `${id}-header`);
  popup.querySelector('input[aria-label="Search themes"]')?.setAttribute("data-testid", `${id}-search`);
  for (const button of Array.from(popup.querySelectorAll("button"))) {
    const label = button.getAttribute("aria-label") ?? "";
    const text = button.textContent ?? "";
    if (label === "Back to search") button.setAttribute("data-testid", `${id}-back`);
    else if (label === "Close" && !state.mobile) button.setAttribute("data-testid", `${id}-close`);
    else if (text === "Select all" || text === "Deselect all") button.setAttribute("data-testid", `${id}-select-all`);
    else if (text.includes("Choose theme file")) {
      button.setAttribute("data-testid", `${id}-choose-file`);
      button.parentElement?.setAttribute("data-testid", `${id}-footer`);
    }
    else if (text === "Import selected variants" || text === "Importing theme…") button.setAttribute("data-testid", `${id}-import`);
    else {
      const result = themeCatalogResults.find((extension) => text.includes(extension.label) && text.includes(extension.namespace));
      if (result) button.setAttribute("data-testid", `${id}-result-${result.namespace}.${result.name}`);
    }
  }
  popup.querySelector('p[role="alert"].min-h-5')?.setAttribute("data-testid", `${id}-status`);
  const items = themePackageItemsOf(state);
  Array.from(popup.querySelectorAll('[role="checkbox"]')).forEach((card) => {
    const index = items.findIndex((item) => (card.textContent ?? "").startsWith(item.name));
    if (index >= 0) card.setAttribute("data-testid", `${id}-variant-${index}:${items[index].path}`);
  });
}

export function ThemeCatalogDialogFixture() {
  const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
  const [ready, setReady] = React.useState(false);
  const [open, setOpen] = React.useState(true);
  React.useLayoutEffect(() => {
    const original = window.fetch;
    window.fetch = stubCatalog(original);
    useUIStore.setState({ isMobile: state.mobile === true });
    setReady(true);
    return () => { window.fetch = original; };
  }, []);
  React.useLayoutEffect(() => {
    if (!frame) return;
    const run = () => {
      observer.disconnect();
      tagDialog(frame);
      observer.observe(frame, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, [frame]);
  return (
    <div
      ref={setFrame}
      dir={state.direction}
      style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", width: state.frame.width, height: state.frame.height }}
    >
      {ready && frame && open ? (
        <I18nProvider>
          <ThemeSystemContext.Provider value={themeSystem}>
            <TooltipProvider>
              <OverlayContainerContext.Provider value={frame}>
                <ThemeCatalogDialog pickFile={() => undefined} fileBusy={state.fileBusy === true} onClose={() => setOpen(false)} />
              </OverlayContainerContext.Provider>
            </TooltipProvider>
          </ThemeSystemContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
