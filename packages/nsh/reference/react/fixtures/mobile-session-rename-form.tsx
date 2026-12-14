import { useLayoutEffect, useState } from "react";

import { MobileSessionRenameForm } from "@/apps/MobileSessionRenameForm";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { mobileSessionRenameFormStates, translatedMobileRename } from "../../../src/ui/mobile-session-rename-form.states";
import type { MobileSessionRenameFormState } from "../../../src/ui/mobile-session-rename-form.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, ai } of [...mobileSessionRenameFormStates, translatedMobileRename]) {
    const form = root.querySelector(`[data-testid="${id}-frame"] > form`);
    if (!form) continue;

    form.setAttribute("data-testid", id);
    form.querySelector("input")?.setAttribute("data-testid", `${id}-input`);
    const parts = ai ? ["ai", "save", "cancel"] : ["save", "cancel"];
    form.querySelectorAll("button").forEach((button, index) => {
      button.setAttribute("data-testid", `${id}-${parts[index]}`);
      button.querySelector("svg")?.setAttribute("data-testid", `${id}-${parts[index]}-icon`);
    });
  }
}

function TranslatedRenameRow() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    let mounted = true;
    const previous = useI18nStore.getState().locale;
    void useI18nStore.getState().setLocale("ar").then((loaded) => { if (mounted) setReady(loaded); });
    return () => { mounted = false; void useI18nStore.getState().setLocale(previous); };
  }, []);
  return ready ? <RenameRow state={translatedMobileRename} /> : null;
}

export function MobileSessionRenameTranslatedFixture() {
  return <I18nProvider><Tagger apply={tag} /><div style={{ padding: 16 }}><TranslatedRenameRow /></div></I18nProvider>;
}

function RenameRow({ state }: { state: MobileSessionRenameFormState }) {
  const { id, width, height = 36, direction, props, ai } = state;
  const { t } = useI18n();
  const [result, setResult] = useState<string | null>(null);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width, height }}>
      {result === null ? (
        <MobileSessionRenameForm
          {...props}
          aiRename={ai ? { disabled: ai.disabled, pending: ai.pending ?? false, hint: t(ai.hintKey), run: () => undefined } : undefined}
          onSubmit={setResult}
          onCancel={() => setResult(props.initialTitle)}
        />
      ) : (
        <div data-testid={`${id}-result`} className="flex h-full min-w-0 items-center pe-2" style={{ paddingInlineStart: props.indent }}>
          <span className="truncate text-[16px] leading-[23px] text-foreground">{result}</span>
        </div>
      )}
    </div>
  );
}

export function MobileSessionRenameFormFixture() {
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {mobileSessionRenameFormStates.map((state) => <RenameRow key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
