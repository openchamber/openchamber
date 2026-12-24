import { useLayoutEffect, useState } from "react";

import { UseProjectOnMachineDialog } from "@/components/machine-work/UseProjectOnMachineDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider } from "@/lib/i18n";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";

import {
  USE_PROJECT_DIRECTORY,
  USE_PROJECT_FRAME,
  USE_PROJECT_LABEL,
  USE_PROJECT_MACHINES,
  USE_PROJECT_STATE_PARAM,
  projectOnMachineState,
  projectSent,
} from "../../../src/ui/use-project-on-machine-dialog.states";
import { Tagger } from "./tag";

const state = projectOnMachineState(new URLSearchParams(location.search).get(USE_PROJECT_STATE_PARAM));

const answer = (path: string, init?: RequestInit): Promise<Response> | null => {
  if (path.endsWith("/projects/match")) {
    if (state.match === "pending") return new Promise(() => undefined);
    if (state.match === "failed") return Promise.resolve(Response.json({ error: "unreachable", code: "unreachable" }, { status: 502 }));
    return Promise.resolve(Response.json(state.match));
  }
  if (path.endsWith("/carry-candidates")) return Promise.resolve(Response.json({ files: state.files, truncated: state.truncated ?? false }));
  const send = /\/nodes\/([0-9a-f]{12})\/projects\/send$/.exec(path);
  if (send && init?.method === "POST") {
    const body: { files?: string[] } = JSON.parse(String(init.body));
    return Promise.resolve(Response.json(projectSent(send[1] ?? "", body.files?.length ?? 0)));
  }
  if (path.endsWith("/satellite") && init?.method === "PUT") return Promise.resolve(Response.json({ satellite: [] }));
  return null;
};

const tagParts = (root: HTMLElement) => {
  const popup = root.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  popup.setAttribute("data-testid", state.id);
  popup.querySelector("h2")?.setAttribute("data-testid", `${state.id}-title`);
  const keep = popup.querySelector('[role="switch"]');
  keep?.setAttribute("data-testid", `${state.id}-keep`);
  keep?.closest("label")?.nextElementSibling?.setAttribute("data-testid", `${state.id}-keep-hint`);
  popup.querySelectorAll('[role="checkbox"]').forEach((box, index) => box.setAttribute("data-testid", `${state.id}-file-${index}`));
  const radios = Array.from(popup.querySelectorAll('[role="radio"]'));
  radios.forEach((radio, index) => radio.setAttribute("data-testid", index === radios.length - 1 && state.match !== "pending" && state.match !== "failed" && !state.match.kept && state.match.checkouts.length > 0 ? `${state.id}-clone` : `${state.id}-checkout-${index}`));
  const footer = popup.querySelector('[data-slot="dialog-footer"]');
  const buttons = Array.from(footer?.querySelectorAll("button") ?? []);
  buttons[0]?.setAttribute("data-testid", `${state.id}-back`);
  buttons[1]?.setAttribute("data-testid", `${state.id}-submit`);
};

export function UseProjectOnMachineDialogFixture() {
  const [ready, setReady] = useState(false);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const original = window.fetch;
    window.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
      return answer(path, init) ?? original(request, init);
    };
    const nodes = useNodesStore.getState();
    const policy = useEnterprisePolicyStore.getState();
    useNodesStore.getState().applyMarks(parseNodeMarks(USE_PROJECT_MACHINES) ?? []);
    useEnterprisePolicyStore.setState({ remoteMachineFiles: state.filesAllowed });
    setReady(true);
    return () => {
      window.fetch = original;
      useNodesStore.setState(nodes);
      useEnterprisePolicyStore.setState(policy);
    };
  }, []);
  return (
    <I18nProvider>
      <Tagger apply={tagParts} />
      <div
        ref={setFrame}
        dir={state.direction}
        style={{ width: USE_PROJECT_FRAME.width, height: USE_PROJECT_FRAME.height, position: "relative", transform: "translateZ(0)", overflow: "hidden" }}
      >
        {ready && frame ? (
          <OverlayContainerContext.Provider value={frame}>
            <UseProjectOnMachineDialog directory={USE_PROJECT_DIRECTORY} label={USE_PROJECT_LABEL} machineId={state.machineId} onClose={() => undefined} />
          </OverlayContainerContext.Provider>
        ) : null}
      </div>
    </I18nProvider>
  );
}
