import { useLayoutEffect, useState } from "react";

import { SignInsHereToo } from "@/components/sections/account/storage/SignInsHereToo";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { linearLikeTrackerDescriptor } from "@/lib/trackers/descriptor.fixture";
import { useTrackerRegistry } from "@/lib/trackers/registry";

import { createWebAPIs } from "../../../../web/src/api";
import { signInProviderDescriptors as providers, signInsHereTooStates } from "../../../src/ui/sign-ins-here-too.states";
import { Tagger } from "./tag";

const linear = linearLikeTrackerDescriptor();
const apis = createWebAPIs();
const sourceControl = apis.sourceControl ? {
  ...apis.sourceControl,
  providers: async () => providers,
  authInstances: async () => [],
  authStatus: async (identity: { provider: string; instance: string }) => ({ ...identity, connected: false as const, status: "disconnected" as const }),
} : undefined;
const trackers = apis.trackers ? {
  ...apis.trackers,
  authStatus: async () => ({ connected: false as const }),
  authStart: () => new Promise<never>(() => undefined),
} : undefined;

const keys = {
  accounts: [{
    accountId: "fixture", keys: "ready", syncs: true, draft: null, enrolment: null, enrolmentEnded: null,
    pendingEnrolments: [], generation: 1, waitingRevocations: 0, error: null,
    devices: [{ id: "desktop", name: "Studio", kind: "desktop", current: false }],
  }],
};

function Frame({ state, activeMode }: { state: (typeof signInsHereTooStates)[number]; activeMode: string }) {
  const { id, width, direction, mode } = state;
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  return (
    <div ref={setContainer} data-testid={`${id}-frame`} data-fixture-mode={mode} dir={direction} style={{ width }}>
      {container && (
        <RuntimeAPIContext.Provider value={activeMode === "unsupported" ? { ...apis, sourceControl: undefined, trackers: undefined } : { ...apis, sourceControl, trackers }}>
          <OverlayContainerContext.Provider value={container}>
            <SignInsHereToo />
          </OverlayContainerContext.Provider>
        </RuntimeAPIContext.Provider>
      )}
    </div>
  );
}

function Frames() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const [activeMode, setActiveMode] = useState("ready");
  useLayoutEffect(() => {
    const originalFetch = window.fetch;
    let suggestionRead = 0;
    let mode = "ready";
    const onInteraction = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const frame = event.target.closest("[data-fixture-mode]");
      const next = frame?.getAttribute("data-fixture-mode");
      if (!next) return;
      mode = next;
      setActiveMode(mode);
      registerRuntimeAPIs(mode === "unsupported" ? { ...apis, sourceControl: undefined, trackers: undefined } : { ...apis, sourceControl, trackers });
      useSourceControlProviderRegistry.setState({
        ordered: providers, byId: new Map(providers.map((provider) => [provider.id, provider])),
        status: mode === "loading" ? "loading" : "ready", holdsList: true,
      });
    };
    document.addEventListener("click", onInteraction, true);
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request.toString(), location.href).pathname;
      if (path === "/api/openchamber-account/sign-ins") {
        const state = signInsHereTooStates[suggestionRead] ?? signInsHereTooStates[1];
        suggestionRead += 1;
        return Promise.resolve(Response.json({ logins: state.logins }));
      }
      if (path === "/api/openchamber-account/keys") return Promise.resolve(Response.json(keys));
      if (path === "/api/integration" && mode === "pending") return new Promise(() => undefined);
      if (path === "/api/plugin") return Promise.resolve(Response.json([{ id: "fixture" }]));
      if (path === "/api/integration") return Promise.resolve(Response.json([]));
      if (path.startsWith("/api/")) return Promise.resolve(Response.json({}, { status: 503 }));
      return originalFetch(request, init);
    };
    registerRuntimeAPIs({ ...apis, sourceControl, trackers });
    useSourceControlProviderRegistry.setState({ ordered: providers, byId: new Map(providers.map((entry) => [entry.id, entry])), status: "ready", holdsList: true });
    useTrackerRegistry.setState({ ordered: [linear], byId: new Map([[linear.id, linear]]), status: "ready", holdsList: true });
    setReady(true);
    return () => {
      window.fetch = originalFetch;
      document.removeEventListener("click", onInteraction, true);
      registerRuntimeAPIs(null);
    };
  }, []);
  return (
    <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
      <Tagger apply={(root) => {
        for (const { id } of signInsHereTooStates) {
          const frame = root.querySelector(`[data-testid="${id}-frame"]`);
          const group = frame?.firstElementChild;
          const list = group?.lastElementChild?.firstElementChild;
          list?.setAttribute("data-testid", id);
          if (list) for (const [index, row] of Array.from(list.children).entries()) {
            row.setAttribute("data-testid", `${id}-row-${index}`);
            row.querySelector("button")?.setAttribute("data-testid", `${id}-row-${index}-action`);
          }
          const popup = frame?.querySelector('[data-slot="dialog-content"]');
          if (!popup) continue;
          popup.setAttribute("data-testid", `${id}-dialog`);
          for (const child of popup.querySelectorAll("button, p, span")) {
            const label = child.textContent?.trim();
            if (label === t("settings.account.signIns.openSettings")) child.setAttribute("data-testid", `${id}-settings`);
            if (label === t("settings.account.signIns.unavailable")) child.setAttribute("data-testid", `${id}-unavailable`);
            if (label === t("settings.common.actions.cancel")) child.setAttribute("data-testid", `${id}-cancel`);
            if (label === t("common.loading")) child.setAttribute("data-testid", `${id}-loading`);
          }
        }
      }} />
      {ready ? signInsHereTooStates.map((state) => <Frame key={state.id} state={state} activeMode={activeMode} />) : null}
    </div>
  );
}

export function SignInsHereTooFixture() {
  return <I18nProvider><Frames /></I18nProvider>;
}
