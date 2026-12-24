import { useState } from "react";

import { ChangesTreeDirectoryRow, ChangesTreeFileRow } from "@/components/views/git/ChangesTreeRows";
import { I18nProvider } from "@/lib/i18n";

import { changesTreeRowsStates } from "../../../src/ui/changes-tree-rows.states";
import type { ChangesTreeRowsState } from "../../../src/ui/changes-tree-rows.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const ignore = () => undefined;

function tagParts(root: HTMLElement) {
  for (const state of changesTreeRowsStates) {
    const { id } = state;
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const row = state.kind === "file" && state.contentWidth ? frame?.firstElementChild?.firstElementChild : frame?.firstElementChild;
    if (!row) continue;
    row.setAttribute("data-testid", id);
    const button = row.querySelector(":scope > button");
    button?.setAttribute("data-testid", `${id}-row`);
    if (state.kind === "directory") {
      button?.querySelector(".tabular-nums")?.setAttribute("data-testid", `${id}-count`);
    }
    const lane = row.querySelector(":scope > div");
    lane?.setAttribute("data-testid", `${id}-lane`);
    const buttons = lane?.querySelectorAll(":scope > span > button") ?? [];
    const hasRevert = state.kind === "directory" || state.revert !== "none";
    buttons.forEach((button, index) => {
      const name = hasRevert ? ["revert", "stage"][index] : ["stage"][index];
      if (name) button.setAttribute("data-testid", `${id}-lane-${name}`);
    });
  }
}

function State({ state }: { state: ChangesTreeRowsState }) {
  const [reviewed, setReviewed] = useState(state.kind === "file" && state.review === true);
  const [expanded, setExpanded] = useState(state.kind === "directory" && state.expanded);
  const staged = state.kind === "file" && state.staged;
  const revert = state.kind === "file" ? state.revert : "idle";
  const actions = {
    stageLabel: staged ? "Unstage" : "Stage",
    stageTooltip: staged ? "Unstage changes" : "Stage changes",
    stageIcon: staged ? ("subtract" as const) : ("add" as const),
    onStage: ignore,
    revert: revert === "none" ? null : { label: "Revert", tooltip: "Revert changes", onRevert: ignore, reverting: revert === "reverting" },
    review: state.kind === "file" && state.review !== undefined ? { reviewed, onToggle: () => setReviewed(!reviewed) } : undefined,
  };
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, overflowX: state.kind === "file" && state.contentWidth ? "hidden" : undefined }}>
      {state.kind === "file" ? (
        state.contentWidth ? (
          <div style={{ width: state.contentWidth }}>
            <ChangesTreeFileRow file={state.file} depth={state.depth} isSelected={state.isSelected} onView={ignore} actions={actions} />
          </div>
        ) : (
          <ChangesTreeFileRow file={state.file} depth={state.depth} isSelected={state.isSelected} onView={ignore} actions={actions} />
        )
      ) : (
        <ChangesTreeDirectoryRow
          path={state.path}
          label={state.label}
          depth={state.depth}
          fileCount={state.fileCount}
          expanded={expanded}
          onToggle={() => setExpanded(!expanded)}
          actions={actions}
        />
      )}
    </div>
  );
}

export function ChangesTreeFileRowFixture() {
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {changesTreeRowsStates.map((state) => (
          <State key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}
