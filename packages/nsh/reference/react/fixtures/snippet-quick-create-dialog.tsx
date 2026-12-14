import * as React from "react";

import { SnippetQuickCreateDialog } from "@/components/snippets/SnippetQuickCreateDialog";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider } from "@/lib/i18n";
import { useSnippetsStore } from "@/stores/useSnippetsStore";

import { snippetQuickCreateDialogState, snippetQuickCreateSnippets } from "../../../src/ui/snippet-quick-create-dialog.states";

const state = snippetQuickCreateDialogState(new URLSearchParams(location.search).get("unit") ?? undefined);

useSnippetsStore.setState({
  snippets: snippetQuickCreateSnippets,
  quickCreate: { name: state.name, content: state.content },
  loadSnippets: () => Promise.resolve(true),
  closeQuickCreate: () => undefined,
  createSnippet: () => {
    if (state.save === "pending") return new Promise(() => undefined);
    if (state.save === "taken") return Promise.resolve({ ok: false, reason: "taken" });
    if (state.save === "failed") return Promise.resolve({ ok: false, reason: "failed" });
    return Promise.resolve({ ok: true });
  },
});

function tag(root: ParentNode, selector: string, id: string) {
  root.querySelector(selector)?.setAttribute("data-testid", id);
}

function tagDialog(frame: HTMLElement) {
  const id = state.id;
  const popup = frame.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;
  popup.setAttribute("data-testid", `${id}-popup`);
  tag(popup, '[data-slot="dialog-header"]', `${id}-header`);
  tag(popup, '[data-slot="dialog-title"]', `${id}-title`);
  tag(popup, '[data-slot="dialog-description"]', `${id}-description`);
  const form = popup.querySelector("form");
  if (!form) return;
  form.setAttribute("data-testid", `${id}-form`);
  const [nameField, contentField] = Array.from(form.children);
  nameField?.setAttribute("data-testid", `${id}-name-field`);
  const row = nameField?.children[1];
  const input = row?.querySelector("input");
  (input?.closest('[data-slot="input"]') ?? row?.firstElementChild)?.setAttribute("data-testid", `${id}-name`);
  row?.querySelector('[data-slot="select-trigger"]')?.setAttribute("data-testid", `${id}-scope`);
  nameField?.children[2]?.setAttribute("data-testid", `${id}-status`);
  contentField?.setAttribute("data-testid", `${id}-content-field`);
  contentField?.lastElementChild?.setAttribute("data-testid", `${id}-content`);
  tag(form, '[data-slot="dialog-footer"]', `${id}-footer`);
  const buttons = form.querySelectorAll('[data-slot="dialog-footer"] button');
  buttons[0]?.setAttribute("data-testid", `${id}-cancel`);
  buttons[1]?.setAttribute("data-testid", `${id}-save`);
}

export function SnippetQuickCreateDialogFixture() {
  const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    if (!frame) return;
    const run = () => {
      observer.disconnect();
      tagDialog(frame);
      observer.observe(frame, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, [frame]);
  return (
    <div
      ref={setFrame}
      dir={state.direction}
      style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", width: state.frame.width, height: state.frame.height }}
    >
      {frame ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <SnippetQuickCreateDialog />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}
