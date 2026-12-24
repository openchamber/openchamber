import { useLayoutEffect, useState } from "react";

import { MoveSessionToMachineDialog } from "@/components/machine-work/MoveSessionToMachineDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { moveFixtureState, movedSession, moveRejected } from "../../../src/ui/move-session-to-machine-dialog.states";
import { Tagger } from "./tag";

export { moveSessionToMachineDialogVariants } from "../../../src/ui/move-session-to-machine-dialog.states";

function tagParts(frame: HTMLElement, id: string) {
  const popup = frame.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  const tag = (node: Element | null | undefined, part: string) => node?.setAttribute("data-testid", `${id}-${part}`);
  popup.querySelector(`[data-testid="${id}-waiting"]`)?.removeAttribute("data-testid");
  popup.setAttribute("data-testid", id);
  tag(popup.querySelector('[data-slot="dialog-title"]'), "title");
  tag(popup.querySelector('[data-slot="dialog-description"]'), "description");
  tag(popup.querySelector("ul > li:first-child"), "branch");
  tag(popup.querySelector("ul > li:nth-child(2)"), "uncommitted");
  const status = popup.querySelector('[role="status"]');
  tag(status, "status");
  tag(status?.firstElementChild, "failure");
  const footer = popup.querySelector('[data-slot="dialog-footer"]');
  tag(footer?.children[0], "close");
  tag(footer?.children[1], "submit");
  tag(footer?.querySelector("[data-spinner]"), "moving");
  const waiting = popup.querySelector(".min-h-24");
  tag(waiting, "waiting");
  tag(waiting?.querySelector("[data-spinner]"), "loading");
  popup.querySelectorAll('button[role="radio"]').forEach((control, index) => {
    tag(control, `checkout-${index + 1}`);
    tag(control.closest("label"), `checkout-row-${index + 1}`);
  });
  const checkbox = popup.querySelector('[role="checkbox"]');
  tag(checkbox?.closest("label"), "push-row");
  tag(checkbox, "push");
  tag(checkbox?.querySelector("svg"), "push-mark");
  tag(popup.querySelector(".overlay-scrollbar-container"), "files");
  Array.from(popup.querySelectorAll("section span[title]")).filter((file) => !file.closest("label"))
    .forEach((file, index) => tag(file, `file-${index + 1}`));
}

export function MoveSessionToMachineDialogFixture() {
  const [state] = useState(() => {
    const params = new URLSearchParams(location.search);
    return moveFixtureState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
  });
  const [open, setOpen] = useState(true);
  const [moved, setMoved] = useState(false);
  const [ready, setReady] = useState(false);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const { nodes, reportedCheckouts, loaded } = useNodesStore.getState();
    const setCurrentSession = useSessionUIStore.getState().setCurrentSession;
    const locale = useI18nStore.getState();
    const originalFetch = globalThis.fetch;
    const surface = window.__OPENCHAMBER_SURFACE__;
    if (state.sheet) window.__OPENCHAMBER_SURFACE__ = "mobile";
    const expectedPath = `/api/openchamber/nodes/${state.props.machineId}/sessions/${state.props.sessionId}/move`;
    useNodesStore.getState().applyMarks(parseNodeMarks(state.machineName
      ? [{ id: state.props.machineId, name: state.machineName, state: "complete", reach: "online" }]
      : []) ?? []);
    useSessionUIStore.setState({ setCurrentSession: async () => { setMoved(true); } });
    let attempts = 0;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.pathname !== expectedPath) return originalFetch(input, init);
      if ((init?.method ?? (input instanceof Request ? input.method : "GET")) === "POST") {
        attempts += 1;
        if (state.move === "pending") return new Promise(() => {});
        if (state.move === "fail-once" && attempts === 1) {
          return Response.json({ code: "session_waiting_shared_page", error: "Session waiting" }, { status: 409 });
        }
        const body = await new Request(url, { body: init?.body, method: "POST" }).json();
        return Response.json(movedSession(body.projectDirectory, body.push));
      }
      if (state.planError === "unknown") return Response.json({}, { status: 500 });
      if (state.planError === "target_changed") return Response.json({ code: state.planError, error: moveRejected }, { status: 409 });
      if (state.planError) return Response.json({ code: state.planError, error: "Move unavailable" }, { status: 409 });
      return state.plan ? Response.json(state.plan) : new Promise(() => {});
    };
    let installed = true;
    if (state.locale === locale.locale) setReady(true);
    else void locale.setLocale(state.locale).then((loaded) => { if (installed) setReady(loaded); });
    return () => {
      installed = false;
      globalThis.fetch = originalFetch;
      window.__OPENCHAMBER_SURFACE__ = surface;
      useNodesStore.setState({ nodes, reportedCheckouts, loaded });
      useSessionUIStore.setState({ setCurrentSession });
      useI18nStore.setState({ locale: locale.locale, dictionary: locale.dictionary });
    };
  }, [state]);

  return (
    <div ref={setFrame} dir={state.direction} style={{ position: "relative", transform: "translateZ(0)", width: state.width, height: state.height, overflow: "hidden" }}>
      {frame && ready && open ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <MoveSessionToMachineDialog {...state.props} onClose={() => setOpen(false)} />
            <Tagger apply={() => tagParts(frame, state.id)} />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
      {!open ? <div data-testid={`${state.id}-closed`} className="size-px" /> : null}
      {moved ? <div data-testid={`${state.id}-moved`} className="size-px" /> : null}
    </div>
  );
}
