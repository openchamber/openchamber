import * as React from "react";

import { PierreDiffCommentOverlays } from "@/components/comments/PierreDiffCommentOverlays";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { EXCERPT, FILE, SELECTED_STYLE, overlayFixture, overlayID, pierreDiffCommentOverlaysStates } from "../../../src/ui/pierre-diff-comment-overlays.states";
import { Tagger } from "./tag";

const mark = (node: Element | null | undefined, testID: string) => node?.setAttribute("data-testid", testID);

function tag(root: HTMLElement) {
  for (const state of pierreDiffCommentOverlaysStates) {
    const prefix = overlayID(state.id);
    const row = root.querySelector(`[data-testid="${prefix}"]`);
    for (const target of row?.querySelectorAll("[data-annotation-id]") ?? []) {
      const id = `${prefix}-${target.getAttribute("data-annotation-id")}`;
      const card = target.firstElementChild;
      mark(card, id);
      mark(card?.querySelector("textarea"), `${id}-field`);
      if (card?.hasAttribute("data-comment-card")) {
        const buttons = card.querySelectorAll("button");
        mark(buttons[0], `${id}-edit`);
        mark(buttons[1], `${id}-delete`);
      }
    }
  }
}

function OverlayFrame({ state }: { state: typeof pierreDiffCommentOverlaysStates[number] }) {
  const id = overlayID(state.id);
  const root = React.useRef<HTMLDivElement | null>(null);
  const initial = overlayFixture(state);
  const [drafts, setDrafts] = React.useState(initial.drafts);
  const [editing, setEditing] = React.useState(state.editingDraftId ?? null);
  const [selection, setSelection] = React.useState(initial.selection);
  const [text, setText] = React.useState(state.commentText ?? "");
  const close = () => { setSelection(null); setEditing(null); };
  const attach = React.useCallback((host: HTMLElement | null) => {
    if (!host || !state.tone || host.shadowRoot) return;
    const shadow = host.attachShadow({ mode: "open" });
    const line = document.createElement("span");
    line.hidden = true;
    line.setAttribute("data-line", "");
    line.setAttribute("data-selected-line", "");
    line.style.setProperty("--diffs-computed-selected-line-bg", SELECTED_STYLE);
    shadow.append(line, document.createElement("slot"));
  }, [state.tone]);
  return (
    <div dir={state.direction} data-testid={`${id}-frame`} style={{ width: state.width }}>
      <div ref={root} data-testid={id}>
        {React.createElement("diffs-container", { ref: attach, style: { display: "block" } }, initial.ids.map((annotationID) => (
          <div key={annotationID} data-testid={`${id}-slot-${annotationID}`} style={{ marginLeft: state.inset }}>
            <div data-annotation-content="" style={{ width: state.targetWidth }}>
              <div data-annotation-id={annotationID} />
            </div>
          </div>
        )))}
        <PierreDiffCommentOverlays
          diffRootRef={root}
          drafts={drafts}
          selection={selection}
          editingDraftId={editing}
          commentText={text}
          onTextChange={setText}
          fileLabel={FILE}
          onSave={() => {
            if (state.refused) return false;
            close();
            return true;
          }}
          onCancel={close}
          onEdit={(draft) => { setEditing(draft.id); setText(draft.text); }}
          onDelete={(draft) => setDrafts((previous) => previous.filter((item) => item.id !== draft.id))}
          review={initial.review}
          reviewItems={initial.reviewItems}
          reviewField={initial.review ? { add: async () => { close(); return true; } } : undefined}
          excerptOf={() => EXCERPT}
        />
      </div>
    </div>
  );
}

export function PierreDiffCommentOverlaysFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {pierreDiffCommentOverlaysStates.map((state) => <OverlayFrame key={state.id} state={state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
