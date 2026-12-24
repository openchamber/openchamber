import { useLayoutEffect, useMemo, useState } from "react";

import { SourceBoardTrackerStatus } from "@/components/sourceBoard/SourceBoardTrackerStatus";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import type { RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { linearLikeTrackerDescriptor } from "@/lib/trackers/descriptor.fixture";
import { useTrackerRegistry } from "@/lib/trackers/registry";

import { createWebAPIs } from "../../../../web/src/api/index";
import { statusStates, trackerStatusFixtures } from "../../../src/ui/source-board-tracker-status.states";

function Sample({ fixture }: { fixture: (typeof trackerStatusFixtures)[number] }) {
  const { id, item, direction, width, outcome } = fixture;
  const apis = useMemo((): RuntimeAPIs => {
    const web = createWebAPIs();
    if (outcome === "no-api") return { ...web, trackers: undefined };
    if (!web.trackers) throw new Error("The web runtime has no tracker API");
    return {
      ...web,
      trackers: {
        ...web.trackers,
        states: async () => {
          if (outcome === "loading") return new Promise(() => undefined);
          if (outcome === "unavailable") return { connected: false };
          return { connected: true, states: outcome === "empty" ? [] : statusStates };
        },
        updateState: async () => {
          if (outcome === "writing") return new Promise(() => undefined);
          if (outcome === "refused") return { connected: true, item: null };
          if (outcome === "throws") throw new Error("Workflow could not be saved");
          return { connected: true, item };
        },
      },
    };
  }, [item, outcome]);
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      {item.state?.name ? <div data-testid={id} style={{ display: "flex", width: "fit-content" }}>
        <RuntimeAPIContext.Provider value={apis}><SourceBoardTrackerStatus item={item} onChanged={() => undefined} /></RuntimeAPIContext.Provider>
      </div> : <RuntimeAPIContext.Provider value={apis}><SourceBoardTrackerStatus item={item} onChanged={() => undefined} /></RuntimeAPIContext.Provider>}
    </div>
  );
}

function FixtureContent() {
  const { label } = useI18n();
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    let active: string | undefined;
    const remember = (event: Event) => {
      if (event.target instanceof Element) active = event.target.closest("[data-testid$='-status']")?.getAttribute("data-testid")?.replace(/-status$/, "") ?? active;
    };
    const tag = () => {
      for (const { id } of trackerStatusFixtures) root.querySelector(`[data-testid="${id}"] button`)?.setAttribute("data-testid", `${id}-status`);
      const menu = document.querySelector('[role="menu"]');
      if (!menu || !active) return;
      for (const row of menu.querySelectorAll('[role="menuitemradio"]')) {
        const state = statusStates.find(({ name }) => row.textContent?.trim() === name);
        if (state) row.setAttribute("data-testid", `${active}-state-${state.id}`);
      }
      for (const child of document.body.children) {
        if (child !== root && !child.contains(root) && child.contains(menu)) root.append(child);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    root.addEventListener("focusin", remember);
    root.addEventListener("pointerdown", remember);
    tag();
    return () => {
      observer.disconnect();
      root.removeEventListener("focusin", remember);
      root.removeEventListener("pointerdown", remember);
    };
  }, []);
  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      <Button data-testid="tracker-uk" onClick={() => void useI18nStore.getState().setLocale("uk")}>{label("uk")}</Button>
      {trackerStatusFixtures.map((fixture) => <Sample key={fixture.id} fixture={fixture} />)}
      <Toaster />
    </div>
  );
}

export function SourceBoardTrackerStatusFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = useTrackerRegistry.getState();
    const linear = linearLikeTrackerDescriptor();
    const jira = linearLikeTrackerDescriptor({ id: "ext-jira", name: "Jira" });
    const readonly = linearLikeTrackerDescriptor({ id: "read-only", capabilities: { ...linear.capabilities, stateUpdate: false } });
    const ordered = [linear, jira, readonly];
    useTrackerRegistry.setState({ ordered, byId: new Map(ordered.map((descriptor) => [descriptor.id, descriptor])), status: "ready", holdsList: true });
    setReady(true);
    return () => useTrackerRegistry.setState(original);
  }, []);
  return ready ? <I18nProvider><TooltipProvider><FixtureContent /></TooltipProvider></I18nProvider> : null;
}
