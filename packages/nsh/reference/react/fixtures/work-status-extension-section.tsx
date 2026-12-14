import { useCallback, useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";
import type { GuestStatusActionEvent } from "@openchamber/sdk";

import { WorkStatusExtensionSection } from "@/components/chat/work-status/WorkStatusExtensionSection";
import { PresenceContext } from "@/components/chat/work-status/presenceContext";
import { WorkStatusTouchContext } from "@/components/chat/work-status/touchContext";
import { PauseClock } from "@/components/ui/pause-clock";
import { useGuestsStore } from "@/lib/guests/store";
import { useI18n } from "@/lib/i18n";
import { I18nContext } from "@/lib/i18n/react-context";
import { getRuntimeUrlResolver, setRuntimeUrlResolver } from "@/lib/runtime-url";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { workStatusExtensionSectionColumns, workStatusExtensionSectionStates } from "../../../src/ui/work-status-extension-section.states";
import type { WorkStatusExtensionSectionState } from "../../../src/ui/work-status-extension-section.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://status-fixture.test", fetch: () => new Promise<Response>(() => {}) });
const REQUEST = /\/api\/guests\/([^/]+)\/service\/request/;
const never = () => new Promise<Response>(() => {});

function tagAll(fixture: HTMLElement) {
  for (const { id, props } of workStatusExtensionSectionStates) {
    const frame = fixture.querySelector(`[data-testid="${id}-frame"]`);
    const root = frame?.querySelector("[data-work-status-section]");
    if (!root) continue;
    root.setAttribute("data-testid", id);
    root.querySelector("button[aria-labelledby][aria-expanded]")?.setAttribute("data-testid", `${id}-toggle`);
    root.querySelector(`[data-guest-status-body="${props.guest.id}"]`)?.setAttribute("data-testid", `${id}-body`);
    root.querySelector("[data-work-status-controls]")?.setAttribute("data-testid", `${id}-controls`);
    for (const control of root.querySelectorAll("[data-work-status-control]")) {
      control.querySelector("button")?.setAttribute("data-testid", `${id}-controls-${control.getAttribute("data-work-status-control")}`);
    }
  }
  const popup = fixture.querySelector("[data-work-status-popup]");
  popup?.setAttribute("data-testid", "ext-section-below-controls-mode-menu");
  const options = popup?.querySelectorAll("[role=menuitemradio]");
  options?.[0]?.setAttribute("data-testid", "ext-section-below-controls-mode-short");
  options?.[1]?.setAttribute("data-testid", "ext-section-below-controls-mode-full");
}

function SectionCase({ state }: { state: WorkStatusExtensionSectionState }) {
  const i18n = useI18n();
  const [present, setPresent] = useState<boolean>();
  const report = useCallback((_id: string, value: boolean) => setPresent(value), []);
  return (
    <div data-testid={`${state.id}-frame`} data-present={present} dir={state.direction ?? "ltr"} style={{ width: state.width ?? 360 }}>
      <PresenceContext.Provider value={report}>
        <WorkStatusTouchContext.Provider value={state.touch ?? false}>
          <I18nContext.Provider value={{
            ...i18n,
            direction: state.direction ?? "ltr",
            locale: state.direction === "rtl" ? "ar" : i18n.locale,
            t: (key, params) => {
              if (state.throws && key === "chat.workStatus.guestView.reading") throw new Error("Fixture source could not render");
              return i18n.t(key, params);
            },
          }}>
            <PauseClock paused><WorkStatusExtensionSection {...state.props} /></PauseClock>
          </I18nContext.Provider>
        </WorkStatusTouchContext.Provider>
      </PresenceContext.Provider>
    </div>
  );
}

export function WorkStatusExtensionSectionFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const savedExpanded = useUIStore.getState().workStatusExpandedSections;
    const catalog = useGuestsStore.getState();
    const resolver = getRuntimeUrlResolver();
    useUIStore.setState({
      workStatusExpandedSections: Object.fromEntries(workStatusExtensionSectionStates.flatMap((state) =>
        state.storedExpanded === undefined ? [] : [[`ext:${state.props.guest.id}`, state.storedExpanded]],
      )),
    });
    useGuestsStore.setState({ status: "idle", guests: [] });
    setRuntimeUrlResolver({
      ...resolver,
      authenticatedAsset: (path, query) =>
        workStatusExtensionSectionStates.find(({ props: { guest } }) => path === `/api/guests/${guest.id}/${guest.icon}`)?.guestIconSrc
        ?? resolver.authenticatedAsset(path, query),
    });
    const original = window.fetch;
    const choices = new Map<string, GuestStatusActionEvent>();
    window.fetch = (request, init) => {
      const url = request instanceof Request ? request.url : String(request);
      const guestId = REQUEST.exec(url)?.[1];
      const state = workStatusExtensionSectionStates.find((candidate) => candidate.props.guest.id === guestId);
      if (!state) return original(request, init);
      const payload = JSON.parse(String(init?.body));
      if (payload.method === "POST") {
        const event: GuestStatusActionEvent = JSON.parse(payload.body);
        if (event.id === "refresh") return never();
        choices.set(state.id, event);
        return Promise.resolve(Response.json({ status: 204, body: "" }));
      }
      if (state.failure === "unreachable" || (state.failAfterAction && choices.has(state.id))) {
        return Promise.resolve(Response.json({ status: 503, body: "" }));
      }
      if (state.failure === "invalid") return Promise.resolve(Response.json({ status: 200, body: "null" }));
      if (!state.view) return never();
      const choice = choices.get(state.id);
      const view = choice?.value === undefined ? state.view : {
        ...state.view,
        controls: state.view.controls?.map((control) => control.kind === "select" && control.id === choice.id
          ? { ...control, value: choice.value }
          : control),
      };
      return Promise.resolve(Response.json({ status: 200, body: JSON.stringify(view) }));
    };
    setReady(true);
    return () => {
      window.fetch = original;
      setRuntimeUrlResolver(resolver);
      useUIStore.setState({ workStatusExpandedSections: savedExpanded });
      useGuestsStore.setState(catalog, true);
    };
  }, []);
  return (
    <LogoProviders>
      <Tagger apply={tagAll} />
      <SyncProvider sdk={sdk} directory="">
        <div data-slot="dialog-content" className="flex items-start gap-3 bg-background p-4 text-foreground">
          {workStatusExtensionSectionColumns.map((column) => (
            <div key={column[0].id} className="flex flex-col items-start gap-3">
              {column.map((state) => ready ? <SectionCase key={state.id} state={state} /> : null)}
            </div>
          ))}
        </div>
      </SyncProvider>
    </LogoProviders>
  );
}
