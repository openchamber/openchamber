import { useLayoutEffect, useRef, useState } from "react";

import { PullRequestWatchStrip } from "@/components/chat/PullRequestWatchStrip";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { changeHostDescriptor, gitlabLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { usePrWatchStore } from "@/sync/pr-watch";

import {
  pullRequestWatchStripStates,
  watchFixtureLocale,
  watchFixtureSessions,
  watchFixtureToastId,
} from "../../../src/ui/pull-request-watch-strip.states";

type State = (typeof pullRequestWatchStripStates)[number];

function Frame({ state }: { state: State }) {
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (state.props.defaultExpanded) frame.current?.querySelector<HTMLButtonElement>("button[aria-expanded]")?.click();
  }, [state]);
  return (
    <div ref={frame} data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width }}>
      <PullRequestWatchStrip sessionId={state.props.sessionId} />
    </div>
  );
}

function tag(root: HTMLElement) {
  const setId = (element: Element | null | undefined, id: string) => {
    if (element && element.getAttribute("data-testid") !== id) element.setAttribute("data-testid", id);
  };
  const button = (element: Element | null | undefined, id: string) => {
    setId(element, id);
    const description = element?.getAttribute("aria-describedby");
    if (!description) return;
    setId(document.getElementById(description), `${id}-tooltip`);
  };

  for (const { id } of pullRequestWatchStripStates) {
    const strip = root.querySelector(`[data-testid="${id}-frame"] > [role="status"]`);
    if (!strip) continue;
    setId(strip, id);
    const first = strip.firstElementChild;
    const toggle = first?.querySelector("button[aria-expanded]");
    const rows = toggle ? Array.from(strip.children[1]?.children ?? []) : Array.from(strip.children);
    if (toggle) {
      setId(first, `${id}-summary`);
      button(toggle, `${id}-toggle`);
      button(first?.querySelector("button:not([aria-expanded])"), `${id}-stop-all`);
    }
    rows.forEach((row, index) => {
      const rowId = `${id}-row-${index}`;
      setId(row, rowId);
      setId(row.querySelector("span.truncate"), `${rowId}-label`);
      button(row.querySelector("button"), `${rowId}-stop`);
    });
  }
  const toast = document.querySelector("[data-sonner-toast]");
  setId(toast, watchFixtureToastId);
  setId(toast?.querySelector("[data-title]"), `${watchFixtureToastId}-title`);
  setId(toast?.querySelector("[data-icon]"), `${watchFixtureToastId}-icon`);
  setId(toast?.querySelector("[data-button]"), `${watchFixtureToastId}-action`);
  setId(toast?.querySelector("[data-close-button]"), `${watchFixtureToastId}-close`);
}

export function PullRequestWatchStripFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const bySession = usePrWatchStore.getState().bySession;
    const registry = useSourceControlProviderRegistry.getState();
    const locale = useI18nStore.getState();
    const changeHost = changeHostDescriptor();
    const ordered = [
      { ...changeHost, instances: { ...changeHost.instances, defaultInstance: "https://forge.example.com" } },
      gitlabLikeDescriptor(),
    ];
    usePrWatchStore.setState({ bySession: watchFixtureSessions() });
    useSourceControlProviderRegistry.setState({ ordered, byId: new Map(ordered.map((descriptor) => [descriptor.id, descriptor])) });
    useI18nStore.setState({ locale: watchFixtureLocale, dictionary: french });

    const fetch = window.fetch;
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), window.location.href);
      if (url.origin === window.location.origin) {
        const session = pullRequestWatchStripStates.find(({ id }) => url.pathname === `/api/pr-watch/sessions/${id}`);
        if (session && init?.method === "DELETE") return new Response(null, { status: session.stopFails ? 503 : 204 });
        if (url.pathname === "/api/pr-watch") return new Response(null, { status: 503 });
      }
      return fetch(input, init);
    };

    const root = document.getElementById("fixture");
    const observer = new MutationObserver(() => { if (root) tag(root); });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    setReady(true);
    return () => {
      observer.disconnect();
      window.fetch = fetch;
      usePrWatchStore.setState({ bySession });
      useSourceControlProviderRegistry.setState(registry);
      useI18nStore.setState(locale);
    };
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "48px 16px 16px" }}>
          {pullRequestWatchStripStates.map((state) => <Frame key={state.id} state={state} />)}
        </div>
      </TooltipProvider>
      <Toaster />
    </I18nProvider>
  );
}
