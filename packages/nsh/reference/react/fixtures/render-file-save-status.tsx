import { useEffect } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { renderFileSaveStatus } from "@/components/views/files/view/renderFileSaveStatus";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { fileSaveStates } from "../../../src/ui/render-file-save-status.states";
import { Tagger } from "./tag";

const noop = async () => undefined;

function tagStatuses(root: HTMLElement) {
  for (const state of fileSaveStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const status = frame?.querySelector("button") ?? frame?.firstElementChild;
    status?.setAttribute("data-testid", state.id);
  }
}

function Statuses() {
  const { t } = useI18n();
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("state") === "save-uk") void useI18nStore.getState().setLocale("uk");
  }, []);
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
      <Tagger apply={tagStatuses} />
      {fileSaveStates.map((state) => (
        <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", width: state.width, minHeight: 24 }}>
          {renderFileSaveStatus({ ...state, t, fileSaving: { isDirty: state.dirty, saveDraft: async () => true }, saveButtons: { saveCanvas: noop, saveDiagram: noop } }).status}
        </div>
      ))}
    </div>
  );
}

export function FileSaveStatusFixture() {
  return <I18nProvider><TooltipProvider><Statuses /></TooltipProvider></I18nProvider>;
}
