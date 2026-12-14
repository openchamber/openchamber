import { useEffect, useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { FormDock } from "@/components/chat/FormDock";
import { initialFormValues, valueOf } from "@/components/chat/formCardState";
import { formDraftScope, saveFormDraft } from "@/components/chat/formDrafts";
import { FormDockModeContext } from "@/components/chat/formsInChat";
import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { DEFERRED_QUESTION_NOTE, noteQuestionFormSnapshot } from "@/sync/recoverable-questions";
import { SyncProvider, useDirectoryStore } from "@/sync/sync-context";

import { FORM_DIRECTORY, FORM_SESSION, formDockStateOf, formRecovered } from "../../../src/ui/form-dock.states";
import { Tagger } from "./tag";

const state = formDockStateOf(new URLSearchParams(window.location.search).get("state"));
const sdk = OpenCode.make({ baseUrl: "http://form.test", fetch: () => new Promise<Response>(() => undefined) });

function Dock() {
  const { t } = useI18n();
  const store = useDirectoryStore(FORM_DIRECTORY, { bootstrap: false });
  const [mode, setMode] = useState(state.mode);
  useLayoutEffect(() => {
    useConnectionRecoveryStore.setState({ actionsUnavailable: state.offline ?? false });
    if (state.locale) void useI18nStore.getState().setLocale(state.locale);
    if (state.recovery) {
      noteQuestionFormSnapshot(FORM_DIRECTORY, [formRecovered]);
      store.setState({ part: { "msg-ask": [{
        id: "tool-ask", sessionID: FORM_SESSION, messageID: "msg-ask", type: "tool", callID: "call-ask", tool: "question",
        state: { status: "error", input: {}, error: state.recovery === "deferred-on-send" ? DEFERRED_QUESTION_NOTE : "Tool execution interrupted", errorType: state.recovery === "deferred-on-send" ? "tool.execution" : "aborted", time: { start: 1, end: 2 } },
      }] } });
    }
    const first = state.forms[0];
    if (first && state.answer) {
      const values = initialFormValues(first.fields);
      saveFormDraft(formDraftScope(first, FORM_DIRECTORY), {
        fieldsSignature: first.fields.map(({ key, type }) => `${key}:${type}`).join("|"), step: state.step ?? 0,
        values: { ...values, note: { ...valueOf(values, "note"), text: state.answer } },
      });
    }
    store.setState({ form: { [FORM_SESSION]: state.forms } });
  }, [store]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key === "r") {
        event.preventDefault();
        setMode((mode) => mode === "reading" ? "dock" : "reading");
      }
      if (event.ctrlKey && event.key === "e") store.setState({ form: { [FORM_SESSION]: state.forms.map((form) => ({ ...form })) } });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [store]);
  const tags = (root: HTMLElement) => {
    const dock = root.querySelector('[role="dialog"], [role="region"]');
    dock?.setAttribute("data-testid", state.id);
    const labels = [
      ["toggle", t("chat.formDock.expandAria")], ["toggle", t("chat.formDock.collapseAria")],
      ["reveal", t("chat.formDock.showInChatAria")], ["copy-markdown", t("chat.questionCard.copyMarkdown")],
      ["copy-json", t("chat.questionCard.copyJson")], ["submit", t("chat.formCard.submit")],
      ["next", t("chat.questionCard.next")], ["back", t("chat.formDock.back")], ["dismiss", t("chat.questionCard.dismiss")],
    ];
    for (const button of dock?.querySelectorAll("button") ?? []) {
      const pair = labels.find(([, label]) => label === (button.getAttribute("aria-label") ?? button.textContent?.trim()));
      if (pair) button.setAttribute("data-testid", `${state.id}-${pair[0]}`);
    }
    dock?.querySelectorAll('[role="tab"]').forEach((tab, index) => tab.setAttribute("data-testid", `${state.id}-step-${index}`));
    dock?.querySelector("textarea")?.setAttribute("data-testid", `${state.id}-note-text`);
  };
  return (
    <div dir={state.direction} style={{ width: state.width, paddingTop: 280, position: "relative" }}>
      <Tagger apply={tags} />
      <div data-composer-bound="" style={{ position: "relative" }}>
        <FormDockModeContext.Provider value={mode}>
          <FormDock sessionId={FORM_SESSION} directory={FORM_DIRECTORY} hidden={state.hidden ?? false} />
        </FormDockModeContext.Provider>
      </div>
    </div>
  );
}

export function FormDockFixture() {
  return <SyncProvider sdk={sdk} directory={FORM_DIRECTORY}><I18nProvider><TooltipProvider><Dock /></TooltipProvider></I18nProvider></SyncProvider>;
}
