import { useLayoutEffect, useState } from "react";

import { NewSpaceDialog } from "@/components/session/spaces/NewSpaceDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import {
  NEW_SPACE_CATALOG,
  NEW_SPACE_CURRENT_PROVIDER,
  NEW_SPACE_FRAME,
  NEW_SPACE_PROJECT,
  NEW_SPACE_TEST_ID,
  newSpaceFixtureScenario,
} from "../../../src/ui/new-space-dialog.states";

const json = (text: string) => Promise.resolve(new Response(text, { status: 200, headers: { "Content-Type": "application/json" } }));

const scenario = newSpaceFixtureScenario(new URLSearchParams(location.search).get("state"));
const ROUTES: [string, () => Promise<Response>][] = [
  ["/api/openchamber/spaces/places", () => json(JSON.stringify({ places: scenario.places }))],
  ["/api/openchamber/spaces/logins", () => json(JSON.stringify({ logins: [] }))],
  ["/api/openchamber/spaces/custom-providers", () => json(JSON.stringify({ providers: [] }))],
  ["/api/openchamber/spaces/catalog-providers", () => json(JSON.stringify({ providers: NEW_SPACE_CATALOG }))],
  ["/api/git/status", () => json(JSON.stringify({
    current: "main",
    tracking: null,
    ahead: 0,
    behind: 0,
    isClean: scenario.files.length === 0,
    files: scenario.files.map((path) => ({ path, index: " ", working_dir: "M" })),
  }))],
];

function installEnvironment() {
  const pageFetch = window.fetch;
  const random = Math.random;
  const previousProvider = useConfigStore.getState().currentProviderId;
  const previousMobile = useUIStore.getState().isMobile;
  Math.random = () => 0;
  useConfigStore.setState({ currentProviderId: NEW_SPACE_CURRENT_PROVIDER });
  useUIStore.setState({ isMobile: scenario.mobile });
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const route = ROUTES.find(([path]) => url.pathname === path);
    return route ? route[1]() : pageFetch(input, init);
  };
  return () => {
    window.fetch = pageFetch;
    Math.random = random;
    useConfigStore.setState({ currentProviderId: previousProvider });
    useUIStore.setState({ isMobile: previousMobile });
  };
}

const id = (part: string) => `${NEW_SPACE_TEST_ID}-${part}`;

const tagParts = () => {
  const popup = document.querySelector<HTMLElement>('[data-slot="dialog-content"], [role="dialog"][aria-label="New isolated space"]');
  if (!popup) return;
  const tag = (element: Element | null | undefined, part: string) => {
    if (element && element.getAttribute("data-testid") !== id(part)) element.setAttribute("data-testid", id(part));
  };
  tag(popup, "popup");
  tag(popup.querySelector('[data-slot="dialog-header"]'), "header");
  tag(popup.querySelector('[data-slot="dialog-title"], h2'), "title");
  tag(popup.querySelector('[data-slot="dialog-description"]'), "description");
  tag(popup.querySelector('[data-slot="dialog-footer"]'), "footer");
  const sections = [...popup.querySelectorAll("section")];
  ["name", "place", "start", "network", "models"].forEach((key, index) => {
    const section = sections[index];
    tag(section, `${key}-block`);
    tag(section?.querySelector("h3"), `${key}-label`);
  });
  tag(sections[0]?.querySelector("input"), "name");
  const buttons = [...popup.querySelectorAll("button")];
  tag(buttons.find((button) => button.textContent?.trim() === "Cancel"), "cancel");
  tag(buttons.find((button) => button.textContent?.trim() === "Create space"), "submit");
  tag(popup.querySelector('[data-slot="dialog-footer"] p'), "status");
  const radios = (section: Element | undefined) => [...(section?.querySelectorAll('[role="radio"]') ?? [])];
  radios(sections[1]).forEach((radio, index) => tag(radio, `place-${index}`));
  tag(sections[1]?.querySelector("p.text-status-error"), "place-failed");
  if (scenario.files.length === 0) tag(sections[2]?.querySelector("p"), "start-clean-only");
  const [clean, uncommitted] = radios(sections[2]);
  tag(clean, "start-clean");
  tag(uncommitted, "start-uncommitted");
  tag(sections[2]?.querySelector(".ps-6 > button"), "files-toggle");
  sections[2]?.querySelectorAll("li").forEach((file, index) => tag(file, `file-${index}`));
  const [allowlist, open] = radios(sections[3]);
  tag(allowlist, "network-allowlist");
  tag(open, "network-open");
  tag(sections[3]?.querySelector('[data-slot="input"]'), "domain-input");
  sections[3]?.querySelectorAll(".flex-wrap > span").forEach((chip, index) => {
    tag(chip, `domain-${index}`);
    tag(chip.querySelector("button"), `domain-${index}-remove`);
  });
  tag([...(sections[3]?.querySelectorAll("p.text-status-error") ?? [])][0], "domain-error");
  const providers = [...(sections[4]?.querySelectorAll(":scope > div > div") ?? [])];
  providers.forEach((provider, index) => {
    tag(provider, `provider-${index}`);
    tag(provider.querySelector('[role="checkbox"], button'), `provider-${index}-check`);
  });
};

export function NewSpaceDialogFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(true);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const release = installEnvironment();
    const observer = new MutationObserver(tagParts);
    observer.observe(document.body, { childList: true, subtree: true });
    setReady(true);
    return () => { observer.disconnect(); release(); };
  }, []);
  return (
    <div ref={setFrame} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...NEW_SPACE_FRAME }}>
      <button type="button" data-testid="new-space-reopen" onClick={() => setOpen(true)}>Open dialog</button>
      {frame && ready ? (
        <I18nProvider>
          <TooltipProvider>
            <OverlayContainerContext.Provider value={frame}>
              <NewSpaceDialog open={open} onOpenChange={setOpen} project={NEW_SPACE_PROJECT} />
            </OverlayContainerContext.Provider>
          </TooltipProvider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
