import { host, keymap, signal, Storage, View } from "nsh";

import { initialFormValues, valueOf } from "@/components/chat/formCardState";
import type { FormDraft } from "@/components/chat/formDrafts";

import { showLocale } from "../../src/lib/i18n";
import { Toaster } from "../../src/ui/sonner";
import { FormDock } from "../../src/ui/form-dock";
import type { FormDockDrafts } from "../../src/ui/form-dock";
import { FORM_DIRECTORY, FORM_SESSION, formDockStateOf, formConsent, formRecovered } from "../../src/ui/form-dock.states";

export function FormDockFixture() {
  const state = formDockStateOf(String(host.params.state ?? ""));
  if (state.locale) void showLocale(state.locale);
  const forms = signal(state.forms);
  const mode = signal(state.mode);
  const runtimeKey = signal("a");
  const draftsByScope = new Map<string, FormDraft>();
  const drafts: FormDockDrafts = {
    scope: (form, directory, key) => ({ runtimeKey: key, directory: directory ?? "", sessionID: form.sessionID, formID: form.id }),
    load: (scope) => draftsByScope.get(JSON.stringify(scope)) ?? null,
    save: (scope, draft) => {
      draftsByScope.set(JSON.stringify(scope), draft);
      void Storage.setItem(`draft-${scope.runtimeKey}`, JSON.stringify(draft));
    },
    drop: (scope) => { draftsByScope.delete(JSON.stringify(scope)); },
  };
  const first = state.forms[0];
  if (state.answer && first) {
    const fieldsSignature = first.fields.map(({ key, type }) => `${key}:${type}`).join("|");
    const values = initialFormValues(first.fields);
    drafts.save(drafts.scope(first, FORM_DIRECTORY, runtimeKey()), { fieldsSignature, step: state.step ?? 0, values: { ...values, note: { ...valueOf(values, "note"), text: state.answer } } });
  }
  const recovered = signal(state.recovery ? [{ form: formRecovered, directory: FORM_DIRECTORY, sessionID: FORM_SESSION, toolMessageID: "msg-ask", evidence: state.recovery }] : []);
  keymap.bind("ctrl+r", () => mode.set(mode() === "reading" ? "dock" : "reading"), { when: "always", overFocused: true });
  keymap.bind("ctrl+e", () => forms.update((entries) => entries.map((form) => ({ ...form }))), { when: "always", overFocused: true });
  keymap.bind("ctrl+b", () => runtimeKey.set(runtimeKey() === "a" ? "b" : "a"), { when: "always", overFocused: true });
  return (
    <View testID="fixture" class="items-start bg-background text-foreground" style={{ width: state.width, direction: state.direction }}>
      <View class="relative w-full mt-[280px]">
      <FormDock
        testID={state.id}
        sessionId={FORM_SESSION}
        directory={FORM_DIRECTORY}
        mode={mode()}
        hidden={state.hidden ?? false}
        forms={forms()}
        recovered={recovered()}
        offline={state.offline}
        drafts={drafts}
        runtimeKey={runtimeKey()}
        consentOf={(form) => form.id === formConsent.id ? { step: "choice", fieldKey: "choice", options: [{ value: "allow", label: "Allow" }, { value: "choose", label: "Choose" }, { value: "disable", label: "Disable" }] } : null}
        revealWaitingPage={(sessionID, blockId) => { void Storage.setItem("revealed", JSON.stringify({ sessionID, blockId })); }}
        replyToForm={async (sessionID, formID, answer) => {
          await Storage.setItem("reply", JSON.stringify({ sessionID, formID, answer }));
          forms.update((list) => list.filter((form) => form.id !== formID));
        }}
        cancelForm={async (sessionID, formID) => {
          if (host.params.cancel === "fails") throw new Error("refused");
          await Storage.setItem("cancel", JSON.stringify({ sessionID, formID }));
          forms.update((list) => list.filter((form) => form.id !== formID));
        }}
        cancelRecoveredForm={(sessionID, formID) => {
          void Storage.setItem("cancel-recovered", JSON.stringify({ sessionID, formID }));
          recovered.set([]);
        }}
      />
      </View>
      <If when={host.params.cancel === "fails"}><Toaster /></If>
    </View>
  );
}
