import { useState } from "react";
import type { EditorView } from "@codemirror/view";

import { CodeMirrorEditor } from "@/components/ui/CodeMirrorEditor";
import { GoToLineDialog } from "@/components/views/GoToLineDialog";
import { I18nProvider } from "@/lib/i18n";

import { goToLineDialogStates, goToLineDocument } from "../../../src/ui/go-to-line-dialog.states";
import type { GoToLineDialogState } from "../../../src/ui/go-to-line-dialog.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const INLINE_TOOLTIP = "go-to-line-dialog-inline-tooltip";

function tagParts(root: HTMLElement) {
  for (const { id, props } of goToLineDialogStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const panel = frame?.querySelector("[data-editor-overlay]");
    if (!panel) continue;
    panel.setAttribute("data-testid", id);
    panel.querySelector("input")?.setAttribute("data-testid", `${id}-input`);
    if (props.variant === "inline") {
      panel.querySelector("button")?.setAttribute("data-testid", `${id}-go`);
    } else {
      panel.querySelector("input")?.nextElementSibling?.setAttribute("data-testid", `${id}-helper`);
    }
  }
  root.querySelector('[data-slot="tooltip-content"]')?.setAttribute("data-testid", INLINE_TOOLTIP);
}

function State({ state }: { state: GoToLineDialogState }) {
  const { id, width, direction, editor, props } = state;
  const [open, setOpen] = useState(props.open);
  const [view, setView] = useState<EditorView | null>(null);
  const dialog = <GoToLineDialog open={open} onOpenChange={setOpen} variant={props.variant} viewRef={{ current: view }} />;
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <div data-testid={`${id}-toolbar`} className="flex h-8 items-center">
        {props.variant === "inline" ? dialog : null}
      </div>
      <div data-testid={`${id}-editor`} className="relative h-40 overflow-hidden rounded-md border border-border bg-background">
        {editor ? <CodeMirrorEditor value={goToLineDocument} onChange={() => undefined} onViewReady={setView} enableSearch={false} /> : null}
        {props.variant === "overlay" ? dialog : null}
      </div>
    </div>
  );
}

export function GoToLineDialogFixture() {
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagParts} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {goToLineDialogStates.map((state) => (
          <State key={state.id} state={state} />
        ))}
      </div>
    </I18nProvider>
  );
}
