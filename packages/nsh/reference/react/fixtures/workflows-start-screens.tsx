import { useLayoutEffect, useRef, useState } from "react";

import { WorkflowsEmptyState, WorkflowsEnableState } from "@/components/chat/workflows/WorkflowsStartScreens";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useUIStore } from "@/stores/useUIStore";

import {
  WORKFLOWS_START_ERROR,
  WORKFLOWS_START_LOCALE,
  workflowsManagedState,
  workflowsStartScreensColumns,
  workflowsStartScreensStates,
} from "../../../src/ui/workflows-start-screens.states";
import type { WorkflowsStartScreenState } from "../../../src/ui/workflows-start-screens.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const state of [...workflowsStartScreensStates, workflowsManagedState]) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const scroller = frame?.querySelector(".overlay-scrollbar-container");
    if (!scroller) continue;

    const isEmpty = Boolean(scroller.querySelector("section"));
    const id = state.kind === "enable" && isEmpty ? `${state.id}-saved` : state.id;
    const set = (node: Element | null | undefined, suffix = "") => node?.setAttribute("data-testid", `${id}${suffix}`);
    set(scroller);
    set(scroller.querySelector("h2"), "-title");
    set(scroller.querySelector("p"), "-body");
    set(scroller.querySelector("h3"), "-examples");
    set(scroller.querySelector("button"), isEmpty ? "-new" : "-enable");
    const rows = scroller.querySelectorAll("section button");
    for (const [index, example] of ["review", "triage", "pr"].entries()) {
      const row = rows[index];
      set(row, `-${example}`);
      set(row?.querySelector(":scope > span > span"), `-${example}-title`);
      set(row?.lastElementChild, `-${example}-hint`);
    }
  }
  root.querySelector("[data-sonner-toast][data-type='error']")?.setAttribute("data-testid", WORKFLOWS_START_ERROR);
}

function Frame({ state, onEnable }: { state: WorkflowsStartScreenState; onEnable?: () => void }) {
  const enabled = useUIStore((store) => store.agentWorkflowToolEnabled);
  const [preset, setPreset] = useState<string>();
  return (
    <div
      data-testid={`${state.id}-frame`}
      data-opened-preset={preset}
      dir={state.direction}
      style={{ width: state.width, height: state.height }}
      onClickCapture={(event) => {
        if (event.target instanceof Element && event.target.closest("button")) onEnable?.();
      }}
    >
      {state.kind === "empty" || (state.kind === "enable" && enabled) ? (
        <WorkflowsEmptyState onNew={(value) => setPreset(JSON.stringify(value))} />
      ) : (
        <WorkflowsEnableState />
      )}
    </div>
  );
}

function Fixture({ managed = false }: { managed?: boolean }) {
  const locale = useI18nStore((store) => store.locale);
  const requestKind = useRef<WorkflowsStartScreenState["kind"]>("enable");
  useLayoutEffect(() => {
    const workflows = useEnterprisePolicyStore.getState().workflows;
    const { agentWorkflowToolEnabled } = useUIStore.getState();
    const previousFetch = window.fetch;
    useEnterprisePolicyStore.setState({ workflows: { ...workflows, enabled: !managed } });
    useUIStore.setState({ agentWorkflowToolEnabled: false });
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (init?.method !== "PUT" || url.pathname !== "/api/config/settings") {
        return previousFetch.call(window, input, init);
      }
      if (requestKind.current === "pending") return new Promise<Response>(() => {});
      if (requestKind.current === "failure") {
        if (new URLSearchParams(location.search).get("rejectSave") === "true") throw new Error("Settings write rejected");
        return new Response(null, { status: 500 });
      }
      return Response.json({ agentWorkflowToolEnabled: true });
    };
    void useI18nStore.getState().setLocale(WORKFLOWS_START_LOCALE);
    return () => {
      window.fetch = previousFetch;
      useEnterprisePolicyStore.setState({ workflows });
      useUIStore.setState({ agentWorkflowToolEnabled });
    };
  }, [managed]);

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {locale === WORKFLOWS_START_LOCALE && (managed ? <Frame state={workflowsManagedState} /> : (
          workflowsStartScreensColumns.map((column) => (
            <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
              {column.map((state) => (
                <Frame key={state.id} state={state} onEnable={() => { requestKind.current = state.kind; }} />
              ))}
            </div>
          ))
        ))}
      </div>
      {!managed && <Toaster />}
    </I18nProvider>
  );
}

export function WorkflowsStartScreensFixture() {
  return <Fixture />;
}

export function WorkflowsStartScreensManagedFixture() {
  return <Fixture managed />;
}
