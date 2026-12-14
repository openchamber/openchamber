import { useLayoutEffect, useState } from "react";

import { WholeFileCommentButton } from "@/components/comments/WholeFileCommentButton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";

import { wholeFileCommentButtonLocale, wholeFileCommentButtonStates } from "../../../src/ui/whole-file-comment-button.states";
import type { WholeFileCommentButtonState } from "../../../src/ui/whole-file-comment-button.states";
import { Tagger } from "./tag";

function tagButtons(root: HTMLElement) {
  for (const { id } of wholeFileCommentButtonStates) {
    root.querySelector(`[data-testid="${id}-frame"] button`)?.setAttribute("data-testid", id);
  }
}

function State({ state }: { state: WholeFileCommentButtonState }) {
  const { id, width, direction, props } = state;
  const [active, setActive] = useState(props.active);
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width, display: "flex" }}>
      <WholeFileCommentButton active={active} onClick={() => setActive((previous) => !previous)} />
    </div>
  );
}

export function WholeFileCommentButtonFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: wholeFileCommentButtonLocale, dictionary: dict });
    return () => useI18nStore.setState({ locale, dictionary });
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tagger apply={tagButtons} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 40, padding: 16 }}>
          {wholeFileCommentButtonStates.map((state) => <State key={state.id} state={state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
