import { useEffect, useState } from "react";

import { SnippetsPage } from "@/components/sections/snippets/SnippetsPage";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { selectSettingsTarget } from "@/lib/settings/machine-target";
import { getSettingsSnippetsStore } from "@/stores/useSnippetsStore";

import { snippetsPageActions, snippetsPageState } from "../../../src/ui/snippets-page.states";
import { Tagger } from "./tag";

const params = new URLSearchParams(location.search);
const state = snippetsPageState(params.get("state") ?? (location.hash.slice(1) || params.get("unit")));
const { id } = state;

function tag(root: HTMLElement) {
  const frame = root.querySelector(`[data-testid="${id}-frame"]`);
  if (!frame) return;
  const fields = frame.querySelector("fieldset");
  frame.firstElementChild?.setAttribute("data-testid", fields ? id : `${id}-empty`);
  if (!fields) return;
  const [name, description, aliases] = fields.querySelectorAll('input:not([aria-hidden="true"])');
  name?.setAttribute("data-testid", `${id}-name`);
  description?.setAttribute("data-testid", `${id}-description-input`);
  aliases?.setAttribute("data-testid", `${id}-aliases-input`);
  aliases?.parentElement?.setAttribute("data-testid", `${id}-aliases`);
  aliases?.parentElement?.querySelectorAll("button").forEach((button) => {
    const alias = button.previousElementSibling?.textContent?.slice(1);
    if (!alias) return;
    button.parentElement?.setAttribute("data-testid", `${id}-aliases-chip-${alias}`);
    button.setAttribute("data-testid", `${id}-aliases-remove-${alias}`);
  });
  fields.querySelector('[aria-live="polite"]')?.setAttribute("data-testid", `${id}-name-preview`);
  fields.querySelector('[data-slot="select-trigger"]')?.setAttribute("data-testid", `${id}-scope`);
  const section = fields.querySelector('[data-settings-item="snippets.content"]');
  const modes = section?.querySelector('[role="group"]');
  modes?.setAttribute("data-testid", `${id}-mode`);
  modes?.children[0]?.setAttribute("data-testid", `${id}-edit-mode`);
  modes?.children[1]?.setAttribute("data-testid", `${id}-preview-mode`);
  section?.querySelector("h2 + button, h2 ~ button")?.setAttribute("data-testid", `${id}-hint`);
  const textarea = section?.querySelector("textarea");
  textarea?.setAttribute("data-testid", `${id}-text-field`);
  textarea?.parentElement?.parentElement?.setAttribute("data-testid", `${id}-text`);
  section?.querySelector('[role="separator"]')?.setAttribute("data-testid", `${id}-text-resize`);
  const preview = section?.querySelector(".oc-tile");
  preview?.setAttribute("data-testid", `${id}-preview`);
  preview?.querySelector("pre")?.setAttribute("data-testid", `${id}-preview-ready`);
  const status = preview?.querySelector("p");
  status?.setAttribute("data-testid", `${id}-preview-${status.textContent ? state.preview : "loading"}`);
  section?.lastElementChild?.lastElementChild?.querySelector("button")?.setAttribute("data-testid", `${id}-save`);

  frame.querySelectorAll('[data-slot="select-item"]').forEach((item, index) => {
    item.setAttribute("data-testid", `${id}-scope-item-${index === 0 ? "global" : "project"}`);
  });
}

export function SnippetsPageFixture() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    selectSettingsTarget("library", null, state.directory ?? null);
    const store = getSettingsSnippetsStore();
    store.setState(snippetsPageActions(state, store.getState, store.setState));
    void useI18nStore.getState().setLocale(state.locale).then(setReady);
  }, []);

  return (
    <I18nProvider>
      <TooltipProvider>
        {ready ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", padding: 16 }}>
            <div data-slot="dialog-content" dir={state.locale === "ar" ? "rtl" : "ltr"} data-testid={`${id}-frame`} style={{ width: state.width, height: state.height, display: "flex", flexDirection: "column" }}>
              <SnippetsPage />
            </div>
          </div>
        ) : null}
        <Toaster />
        <Tagger apply={tag} />
      </TooltipProvider>
    </I18nProvider>
  );
}
