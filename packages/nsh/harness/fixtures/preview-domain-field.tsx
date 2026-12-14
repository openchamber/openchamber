import { batch, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { PreviewDomainField } from "../../src/ui/preview-domain-field";
import {
  failingDomain, invalidDomain, previewDomainFieldStates, previewDomainLocale, retryDomain, savingDomain,
  updatedDomain, type PreviewDomainFieldState,
} from "../../src/ui/preview-domain-field.states";
import { probe } from "../probe";

function PreviewDomainRow({ state }: { state: PreviewDomainFieldState }) {
  const { id, width, direction, phase, storedValue } = state;
  const invalid = signal(phase === "invalid" || phase === "save-failed-invalid");
  const failed = signal(phase === "load-failed" || phase === "save-failed" || phase === "save-failed-invalid" || phase === "retrying");
  const saving = phase === "saving" || phase === "retrying";
  const value = signal(invalid() ? invalidDomain : phase === "saving" ? savingDomain : phase === "retrying" ? retryDomain : storedValue);
  let saved = storedValue;
  const save = async () => {
    const draft = value();
    probe(`${id}:blur:${draft}`)();
    if (draft === undefined || draft === saved) return;
    if (draft !== "" && draft !== updatedDomain && draft !== failingDomain) {
      invalid.set(true);
      return;
    }
    probe(`${id}:write:${draft}`)();
    batch(() => {
      failed.set(draft === failingDomain);
      if (!failed()) saved = draft;
      value.set(saved);
    });
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <PreviewDomainField
        testID={id}
        previewDomain={storedValue === undefined && phase === undefined ? undefined : {
          value: value(),
          setValue: (next) => {
            probe(`${id}:change:${next}`)();
            value.set(next);
          },
          invalid: invalid(),
          setInvalid: (next) => invalid.set(next),
          failed: failed(),
          saving,
          save,
        }}
      />
    </View>
  );
}

export function PreviewDomainFieldFixture() {
  const ready = signal(false);
  void showLocale(previewDomainLocale).then((loaded) => ready.set(loaded));
  return () => ready() ? (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground antialiased">
      {previewDomainFieldStates.map((state) => <PreviewDomainRow state={state} />)}
    </View>
  ) : null;
}
