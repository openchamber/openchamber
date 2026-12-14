import * as React from "react";

import { SessionRowRename } from "@/components/session/sidebar/sessions/SessionRowRename";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { sessionRowRenameStates, type SessionRowRenameFixtureState } from "../../../src/ui/session-row-rename.states";

const noop = () => undefined;

function Row({ state }: { state: SessionRowRenameFixtureState }) {
  const [draft, setDraft] = React.useState(state.draft);
  const formRef = React.useRef<HTMLFormElement | null>(null);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  return (
    <SessionRowRename
      sessionRowKey={state.id}
      depth={state.depth}
      isTwoLineRow={state.isTwoLineRow}
      isOneLineTimelineRow={state.isOneLineTimelineRow === true}
      isActive={state.isActive === true}
      repeat={state.repeat === true}
      timelineProject={state.project ?? null}
      tooltipProjectLabel={state.project?.label ?? null}
      tooltipBranchLabel={state.branchLabel ?? null}
      branchPlace={state.branchPlace ?? null}
      machineName={state.machineName ?? null}
      primaryRef={state.primaryRef ?? null}
      moreRefCount={state.moreRefCount ?? 0}
      goal={state.goal ? <span data-testid={`${state.id}-goal`}>{state.goal}</span> : null}
      draft={draft}
      setDraft={setDraft}
      onSave={noop}
      onCancel={noop}
      formRef={formRef}
      inputRef={inputRef}
    />
  );
}

function tagRows(root: HTMLElement) {
  for (const state of sessionRowRenameStates) {
    const row = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!row) continue;
    row.setAttribute("data-testid", state.id);
    const form = row.querySelector("form");
    form?.setAttribute("data-testid", `${state.id}-form`);
    form?.querySelector("input")?.setAttribute("data-testid", `${state.id}-input`);
    const buttons = form?.querySelectorAll("button");
    buttons?.[0]?.setAttribute("data-testid", `${state.id}-save`);
    buttons?.[1]?.setAttribute("data-testid", `${state.id}-cancel`);
  }
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tagRows(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function SessionRowRenameFixture() {
  const stateID = new URLSearchParams(location.search).get("state");
  const states = stateID ? sessionRowRenameStates.filter(({ id }) => id === stateID) : sessionRowRenameStates;
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
          {states.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Row state={state} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
