import { useEffect, useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { FormCard } from "@/components/chat/FormCard";
import { initialFormValues, valueOf } from "@/components/chat/formCardState";
import { formDraftScope, saveFormDraft } from "@/components/chat/formDrafts";
import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { FORM_CARD_DIRECTORY, formCardStateOf, recoveryOf } from "../../../src/ui/form-card.states";
import { Tagger } from "./tag";

const state = formCardStateOf(new URLSearchParams(window.location.search).get("state"));
const sdk = OpenCode.make({ baseUrl: "http://form.test", fetch: () => new Promise<Response>(() => undefined) });

function Card() {
  const { t } = useI18n();
  const [visible, setVisible] = useState(false);
  const [form, setForm] = useState(state.form);
  useLayoutEffect(() => {
    useUIStore.setState({ isMobile: state.mobile ?? false });
    useConnectionRecoveryStore.setState({ actionsUnavailable: state.offline ?? false });
    if (state.draft) {
      const values = initialFormValues(state.form.fields);
      saveFormDraft(formDraftScope(state.form, FORM_CARD_DIRECTORY), {
        fieldsSignature: state.form.fields.map(({ key, type }) => `${key}:${type}`).join("|"),
        step: 1,
        values: { ...values, note: { ...valueOf(values, "note"), text: state.draft } },
      });
    }
    if (state.locale) void useI18nStore.getState().setLocale(state.locale);
    setVisible(true);
  }, []);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (!event.ctrlKey) return;
      if (event.key === "r") { event.preventDefault(); setVisible((previous) => !previous); }
      if (event.key === "e") setForm((previous) => ({ ...previous }));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const tag = (root: HTMLElement) => {
    const frame = root.querySelector("[data-form-card-frame]");
    const card = frame?.querySelector(".chat-column > div") ?? frame?.firstElementChild;
    if (!card) return;
    card.setAttribute("data-testid", state.id);
    card.firstElementChild?.setAttribute("data-testid", `${state.id}-header`);
    card.lastElementChild?.setAttribute("data-testid", `${state.id}-footer`);
    const labels = [
      ["submit", t("chat.formCard.submit")], ["cancel", t("chat.formCard.cancel")],
      ["copy-markdown", t("chat.questionCard.copyMarkdown")], ["copy-json", t("chat.questionCard.copyJson")],
      ["color-option-0", "Red"], ["color-option-1", "Blue"],
    ];
    for (const button of card.querySelectorAll("button")) {
      const pair = labels.find(([, name]) => name === (button.getAttribute("aria-label") ?? button.textContent?.trim()));
      if (pair) button.setAttribute("data-testid", `${state.id}-${pair[0]}`);
    }
    card.querySelector("textarea")?.setAttribute("data-testid", `${state.id}-note-text`);
  };
  return (
    <div data-form-card-frame="" dir={state.direction} style={{ width: state.width, paddingTop: 8 }}>
      <Tagger apply={tag} />
      {visible ? <FormCard form={form} inChat={state.inChat} directory={FORM_CARD_DIRECTORY} recovered={recoveryOf(state)} /> : null}
    </div>
  );
}

export function FormCardFixture() {
  return <SyncProvider sdk={sdk} directory={FORM_CARD_DIRECTORY}><I18nProvider><TooltipProvider><Card /></TooltipProvider></I18nProvider></SyncProvider>;
}
