import { useCallback, useEffect, useState } from "react";

import { LinkPrompt } from "@/components/sections/account/storage/LinkPrompt";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { linkPromptCheck, linkPromptColumns, linkPromptLocale, linkPromptStates } from "../../../src/ui/link-prompt.states";
import type { LinkPromptState } from "../../../src/ui/link-prompt.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of linkPromptStates) {
    const prompt = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!prompt) continue;
    prompt.setAttribute("data-testid", id);
    const paragraphs = prompt.querySelectorAll(":scope > p");
    paragraphs[0]?.setAttribute("data-testid", `${id}-question`);
    paragraphs[1]?.setAttribute("data-testid", `${id}-status`);
    const buttons = prompt.querySelectorAll("button");
    if (buttons.length === 2) buttons[0].setAttribute("data-testid", `${id}-confirm`);
    buttons[buttons.length - 1]?.setAttribute("data-testid", `${id}-cancel`);
  }
}

function PromptFrame({ state: { id, width, direction, outcome, props } }: { state: LinkPromptState }) {
  const [open, setOpen] = useState(true);
  const checkCode = useCallback(() => linkPromptCheck(outcome), [outcome]);
  const close = () => setOpen(false);
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      {open ? <LinkPrompt {...props} checkCode={checkCode} onConfirm={close} onDismiss={close} /> : null}
    </div>
  );
}

export function LinkPromptFixture() {
  const locale = useI18nStore((state) => state.locale);
  useEffect(() => { void useI18nStore.getState().setLocale(linkPromptLocale); }, []);
  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div className="inline-flex items-start gap-3 bg-background p-4 text-foreground">
        {locale === linkPromptLocale ? linkPromptColumns.map((column) => (
          <div key={column[0].id} className="flex flex-col items-start gap-3">
            {column.map((state) => <PromptFrame key={state.id} state={state} />)}
          </div>
        )) : null}
      </div>
    </I18nProvider>
  );
}
