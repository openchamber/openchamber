import * as React from "react";

import { InlineCommentInput } from "@/components/comments/InlineCommentInput";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { inlineCommentInputStates, SUGGESTION_CODE } from "../../../src/ui/inline-comment-input.states";

const noop = () => undefined;
const add = () => Promise.resolve(true);
const addPending = () => new Promise<boolean>(() => {});
const suggestionCode = () => SUGGESTION_CODE;

function tagInputs(root: HTMLElement) {
  for (const state of inlineCommentInputStates) {
    const outer = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!outer) continue;
    outer.setAttribute("data-testid", state.id);
    const field = outer.firstElementChild;
    field?.setAttribute("data-testid", `${state.id}-field`);
    field?.querySelector("textarea")?.setAttribute("data-testid", `${state.id}-text-field`);
    const toolbar = state.floating ? null : field?.lastElementChild;
    toolbar?.setAttribute("data-testid", `${state.id}-toolbar`);
    toolbar?.firstElementChild?.setAttribute("data-testid", `${state.id}-context`);
    for (const button of Array.from(field?.querySelectorAll("button") ?? [])) {
      const label = button.getAttribute("aria-label") ?? button.textContent ?? "";
      if (label === "Cancel") button.setAttribute("data-testid", `${state.id}-cancel`);
      else if (label === "Suggest change") button.setAttribute("data-testid", `${state.id}-suggest`);
      else if ((button.textContent ?? "").includes("Add to review")) button.setAttribute("data-testid", `${state.id}-add-to-review`);
      else if (label === "Comment" || label === (state.saveLabel ?? "Attach")) button.setAttribute("data-testid", `${state.id}-save`);
    }
  }
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tagInputs(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function InlineCommentInputFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16, padding: 16 }}>
          {inlineCommentInputStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <InlineCommentInput
                initialText={state.initialText}
                fileLabel={state.fileLabel}
                lineRange={state.lineRange}
                wholeFile={state.wholeFile}
                floating={state.floating}
                band={state.band}
                saveLabel={state.saveLabel}
                saving={state.saving}
                review={state.review ? { add: state.review === "pending" ? addPending : add, suggestionCode: state.review === "suggest" ? suggestionCode : undefined } : undefined}
                onSave={noop}
                onCancel={noop}
              />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
