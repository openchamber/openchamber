import { host, keymap, signal, Storage, View } from "nsh";

import { initialFormValues, valueOf } from "@/components/chat/formCardState";
import type { FormDraft } from "@/components/chat/formDrafts";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { FormCard } from "../../src/ui/form-card";
import type { FormCardDrafts } from "../../src/ui/form-card";
import { FORM_CARD_DIRECTORY, formCardConsent, formCardStateOf, recoveryOf } from "../../src/ui/form-card.states";

export function FormCardFixture() {
  const state = formCardStateOf(String(host.params.state ?? ""));
  useUIStore.setState({ isMobile: state.mobile ?? false });
  if (state.locale) void showLocale(state.locale);
  const visible = signal(true);
  const form = signal(state.form);
  const draftsByScope = new Map<string, FormDraft>();
  const drafts: FormCardDrafts = {
    scope: (value, dir) => ({ runtimeKey: "fixture", directory: dir ?? "", sessionID: value.sessionID, formID: value.id }),
    load: (scope) => draftsByScope.get(JSON.stringify(scope)) ?? null,
    save: (scope, draft) => {
      draftsByScope.set(JSON.stringify(scope), draft);
      void Storage.setItem("card-draft", JSON.stringify(draft));
    },
    drop: (scope) => { draftsByScope.delete(JSON.stringify(scope)); },
  };
  if (state.draft) {
    const values = initialFormValues(state.form.fields);
    drafts.save(drafts.scope(state.form, FORM_CARD_DIRECTORY), {
      fieldsSignature: state.form.fields.map(({ key, type }) => `${key}:${type}`).join("|"),
      step: 1,
      values: { ...values, note: { ...valueOf(values, "note"), text: state.draft } },
    });
  }
  keymap.bind("ctrl+r", () => visible.set(!visible()), { when: "always", overFocused: true });
  keymap.bind("ctrl+e", () => form.update((current) => ({ ...current })), { when: "always", overFocused: true });
  return (
    <View testID="fixture" class="items-start bg-background text-foreground pt-2" style={{ width: state.width, direction: state.direction }}>
      {visible() ? <FormCard
        form={form()}
        directory={FORM_CARD_DIRECTORY}
        testID={state.id}
        offline={state.offline}
        recovered={recoveryOf(state)}
        inChat={state.inChat}
        drafts={drafts}
        consent={state.form === formCardConsent ? { step: "choice", fieldKey: "choice", options: [{ value: "allow", label: "Allow" }, { value: "choose", label: "Choose" }, { value: "disable", label: "Disable" }] } : null}
        replyToForm={async (sessionId, formId, answer) => { await Storage.setItem("card-reply", JSON.stringify({ sessionId, formId, answer })); }}
        cancelForm={async (sessionId, formId) => { await Storage.setItem("card-cancel", JSON.stringify({ sessionId, formId })); }}
        sendRecoveredFormAnswer={async (recovered, text) => { await Storage.setItem("card-recovered", JSON.stringify({ formId: recovered.form.id, text })); }}
        cancelRecoveredForm={(sessionId, formId) => { void Storage.setItem("card-cancel-recovered", JSON.stringify({ sessionId, formId })); }}
      /> : null}
    </View>
  );
}
