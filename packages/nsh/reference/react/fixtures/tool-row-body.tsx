import { useState } from "react";

import { ToolRowBody } from "@/components/chat/message/parts/toolRow/ToolRowBody";
import { formatMessage, LOCALES } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";
import { I18nContext } from "@/lib/i18n/react-context";
import type { I18nContextValue } from "@/lib/i18n/react-context";
import { LOCALE_LABEL_KEYS } from "@/lib/i18n/runtime";

import { initialToolRowCompletion, toolRowBodyLocale, toolRowBodyProgress, toolRowBodyStates } from "../../../src/ui/tool-row-body.states";
import type { ToolRowBodyState } from "../../../src/ui/tool-row-body.states";
import { Tagger } from "./tag";

const i18n: I18nContextValue = {
  locale: toolRowBodyLocale,
  direction: "rtl",
  locales: LOCALES,
  setLocale: () => {},
  label: (locale) => formatMessage(dict, LOCALE_LABEL_KEYS[locale]),
  t: (key, params) => formatMessage(dict, key, params),
};

function tagBody(root: HTMLElement) {
  for (const { id, completion } of toolRowBodyStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const body = frame?.firstElementChild;
    const strip = body?.firstElementChild;
    body?.setAttribute("data-testid", id);
    strip?.setAttribute("data-testid", `${id}-strip`);
    strip?.firstElementChild?.setAttribute("data-testid", `${id}-stroke`);
    const content = strip?.nextElementSibling;
    if (completion === "failed") {
      content?.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-retry`);
    }
    if (content && completion !== "whole" && content.textContent === i18n.t("chat.toolPart.content.loading")) {
      content.setAttribute("data-testid", `${id}-progress`);
    }
  }
}

function RowCase({ state }: { state: ToolRowBodyState }) {
  const [open, setOpen] = useState(true);
  const [retried, setRetried] = useState(false);
  const { id, width, direction, props } = state;
  const completion = retried ? toolRowBodyProgress : initialToolRowCompletion(state, () => setRetried(true));
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      {open ? <ToolRowBody {...props} completion={completion} onToggle={() => setOpen(false)} /> : null}
    </div>
  );
}

export function ToolRowBodyFixture() {
  const selected = new URLSearchParams(location.search).get("case");
  return (
    <I18nContext.Provider value={i18n}>
      <div className="inline-flex flex-col items-start gap-3 bg-background p-4 text-foreground antialiased" dir="ltr">
        <Tagger apply={tagBody} />
        {toolRowBodyStates.filter(({ id }) => !selected || selected === id).map((state) => <RowCase key={state.id} state={state} />)}
      </div>
    </I18nContext.Provider>
  );
}
