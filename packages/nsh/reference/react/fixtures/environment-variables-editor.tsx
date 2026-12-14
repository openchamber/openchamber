import * as React from "react";

import { EnvironmentVariablesEditor } from "@/components/sections/shared/EnvironmentVariablesEditor";
import { I18nProvider } from "@/lib/i18n";

import { environmentVariablesEditorStates } from "../../../src/ui/environment-variables-editor.states";

const answer = (pending?: boolean) => (pending ? new Promise<boolean>(() => undefined) : Promise.resolve(true));

function tagEditor(root: HTMLElement) {
  for (const state of environmentVariablesEditorStates) {
    const editor = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!editor) continue;
    editor.setAttribute("data-testid", state.id);
    const [listOrEmpty, form] = Array.from(editor.children);
    if (state.names.length === 0) listOrEmpty?.setAttribute("data-testid", `${state.id}-empty`);
    else listOrEmpty?.setAttribute("data-testid", `${state.id}-list`);
    Array.from(listOrEmpty?.children ?? []).forEach((item, index) => {
      const name = state.names[index];
      if (!name) return;
      const rowID = `${state.id}-row-${name}`;
      item.setAttribute("data-testid", rowID);
      item.querySelector("span")?.setAttribute("data-testid", `${rowID}-label`);
      const replaceForm = item.querySelector("form");
      if (replaceForm) {
        replaceForm.querySelector("input")?.setAttribute("data-testid", `${rowID}-new-value`);
        const buttons = replaceForm.querySelectorAll("button");
        buttons[0]?.setAttribute("data-testid", `${rowID}-save`);
        buttons[1]?.setAttribute("data-testid", `${rowID}-cancel`);
      } else {
        const buttons = item.querySelectorAll("button");
        buttons[0]?.setAttribute("data-testid", `${rowID}-replace`);
        buttons[1]?.setAttribute("data-testid", `${rowID}-remove`);
      }
    });
    form?.setAttribute("data-testid", `${state.id}-add-form`);
    const inputs = form?.querySelectorAll("input");
    inputs?.[0]?.setAttribute("data-testid", `${state.id}-name`);
    inputs?.[1]?.setAttribute("data-testid", `${state.id}-value`);
    form?.querySelector("button")?.setAttribute("data-testid", `${state.id}-add`);
    form?.querySelector("p")?.setAttribute("data-testid", `${state.id}-invalid`);
  }
}

function Tagger() {
  React.useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const run = () => {
      observer.disconnect();
      tagEditor(root);
      observer.observe(root, { childList: true, subtree: true });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

export function EnvironmentVariablesEditorFixture() {
  return (
    <I18nProvider>
      <Tagger />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 24, padding: 16 }}>
        {environmentVariablesEditorStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <EnvironmentVariablesEditor names={state.names} disabled={state.disabled} onSet={() => answer(state.pending)} onRemove={() => answer(state.pending)} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
