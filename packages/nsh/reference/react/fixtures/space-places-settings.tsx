import { useLayoutEffect, useState } from "react";

import { SpacePlacesSettings } from "@/components/sections/openchamber/SpacePlacesSettings";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { formatMessage, useI18nStore, type I18nKey } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useUIStore } from "@/stores/useUIStore";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { createWebAPIs } from "../../../../web/src/api/index";

import { makeSpacePlacesScenario, spacePlacesSettingsStates, type SpacePlacesSettingsState } from "../../../src/ui/space-places-settings.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";

const API = "/api/openchamber/spaces";

function installPlaces(scenario: ReturnType<typeof makeSpacePlacesScenario>) {
  const fetchOriginal = window.fetch;
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const path = url.pathname;
    try {
      if (path === `${API}/places`) return Response.json({ places: await scenario.listPlaces() });
      if (path === `${API}/machine`) {
        const body = input instanceof Request ? input.clone() : new Response(init?.body);
        const { machine }: { machine: string } = await body.json();
        return Response.json({ place: await scenario.setMachine(machine) });
      }
      if (path === API) {
        if (scenario.journeyError) throw scenario.journeyError;
        return Response.json({ spaces: scenario.spaces });
      }
      const disk = new RegExp(`^${API}/places/([^/]+)/(disk|image|clean-up)$`).exec(path);
      if (disk?.[2] === "disk") return Response.json(await scenario.readDisk(decodeURIComponent(disk[1])));
      if (disk?.[2] === "image") return Response.json(await scenario.pullImage());
      if (disk?.[2] === "clean-up") return Response.json(await scenario.cleanUpDisk());
      if (path === `${API}/places/local/setup`) return Response.json({ job: null });
      return path.startsWith("/api/") ? Response.json({}) : fetchOriginal(input, init);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      return Response.json({ code: "fixture_failed", message: error.message }, { status: 503 });
    }
  };
  return () => { window.fetch = fetchOriginal; };
}

const mark = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

function tag(frame: HTMLElement, id: string) {
  const text = (key: I18nKey) => formatMessage(useI18nStore.getState().dictionary, key);
  const exact = (root: ParentNode, selector: string, label: string) => [...root.querySelectorAll(selector)].find((node) => node.textContent?.trim() === label);
  mark(frame.querySelector('input[aria-label]'), `${id}-machine-input`);
  mark(exact(frame, "button", text("settings.openchamber.spaces.places.machine.remove")), `${id}-machine-remove`);
  mark(
    exact(frame, "button", text("settings.openchamber.spaces.places.machine.check"))
      ?? exact(frame, "button", text("settings.openchamber.spaces.places.machine.checking")),
    `${id}-machine-check`,
  );
  mark(exact(frame, "button", text("settings.openchamber.spaces.places.retry")), `${id}-retry`);
  const disk = `${id}-docker-disk`;
  mark(exact(frame, "button", text("settings.openchamber.spaces.places.image.downloadNow")), `${disk}-download`);
  mark(exact(frame, "p[role='status']", text("settings.openchamber.spaces.places.image.downloadingNote")), `${disk}-pulling`);
  const group = [...frame.querySelectorAll("button")].filter((node) => node.textContent?.trim().startsWith("Free up"));
  mark(group[0], `${disk}-cleanup`);
  const confirm = [...document.querySelectorAll('[role="dialog"]')].find((node) => node.textContent?.includes(text("settings.openchamber.spaces.places.cleanUp.confirmTitle")));
  if (confirm) {
    mark(confirm, `${disk}-confirm`);
    mark(exact(confirm, "button", text("settings.openchamber.spaces.places.cleanUp.cancel")), `${disk}-confirm-cancel`);
    mark(exact(confirm, "button", text("settings.openchamber.spaces.places.cleanUp.confirm")), `${disk}-confirm-confirm`);
  }
}

function Fixture({ state }: { state: SpacePlacesSettingsState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [ready, setReady] = useState(false);
  const [api] = useState(() => createWebAPIs());
  useLayoutEffect(() => {
    const previousMobile = useUIStore.getState().isMobile;
    const previousJourney = useSpacesStore.getState().journey;
    const previousLocale = useI18nStore.getState();
    useUIStore.setState({ isMobile: state.mobile });
    useSpacesStore.setState({ journey: null });
    if (state.variant === "translated") useI18nStore.setState({ locale: "fr", dictionary: french });
    const restore = installPlaces(makeSpacePlacesScenario(state));
    setReady(true);
    return () => {
      restore();
      useUIStore.setState({ isMobile: previousMobile });
      useSpacesStore.setState({ journey: previousJourney });
      if (state.variant === "translated") useI18nStore.setState(previousLocale);
    };
  }, [state]);
  useLayoutEffect(() => {
    if (!frame) return;
    const markView = () => tag(frame, state.id);
    markView();
    const observer = new MutationObserver(markView);
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [frame, state.id]);
  return (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={api}>
        <PortalsInFixture />
        <div className="bg-background p-4" style={{ width: "fit-content" }}>
          <div ref={setFrame} data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width }}>
            <div data-testid={state.id}>
              {ready && frame ? <OverlayContainerContext.Provider value={frame}><SpacePlacesSettings /></OverlayContainerContext.Provider> : null}
            </div>
          </div>
        </div>
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  );
}

export function SpacePlacesSettingsFixture() {
  return <Fixture state={spacePlacesSettingsStates[0]} />;
}

export const spacePlacesSettingsFixtures = spacePlacesSettingsStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
