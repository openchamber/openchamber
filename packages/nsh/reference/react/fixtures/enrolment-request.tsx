import { useLayoutEffect, useRef, useState } from "react";

import { EnrolmentRequest } from "@/components/sections/account/storage/EnrolmentRequest";
import type { EnrolmentRequestActions } from "@/components/sections/account/storage/EnrolmentRequest";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import {
  enrolmentAcceptedCode, enrolmentFixtureLocale, enrolmentMatchChoices, enrolmentRequestColumns, enrolmentRequestStates, enrolmentWrongCodeKey,
} from "../../../src/ui/enrolment-request.states";
import type { EnrolmentRequestState } from "../../../src/ui/enrolment-request.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of enrolmentRequestStates) {
    const card = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!card) continue;
    card.setAttribute("data-testid", id);
    card.firstElementChild?.setAttribute("data-testid", `${id}-title`);

    const setId = (node: Element | null, part: string) => node?.setAttribute("data-testid", `${id}-${part}`);
    const form = card.querySelector("form");
    if (form) {
      setId(card.querySelector(":scope > p:nth-child(2)"), "status");
      setId(form.querySelector("input"), "code");
      const buttons = form.querySelectorAll("button");
      setId(buttons[0], "approve");
      setId(buttons[buttons.length - 1], "deny");
      const hasMatch = !card.querySelector(":scope > p:nth-child(2)");
      const scan = buttons.length > (hasMatch ? 3 : 2);
      if (scan) setId(buttons[1], "scan");
      if (hasMatch) setId(buttons[buttons.length - 2], "match");
      const error = form.querySelector("p");
      if (error?.textContent) setId(error, "error");
      else error?.removeAttribute("data-testid");
    } else {
      setId(card.querySelector(":scope > div > p"), "status");
      const buttons = card.querySelectorAll("button");
      Array.from(buttons).forEach((button, index) => setId(button, index === buttons.length - 1 ? "none" : `choice-${index}`));
    }
  }
}

function RequestFrame({ state }: { state: EnrolmentRequestState }) {
  const { id, width, direction, scan, props, deferred } = state;
  const { t } = useI18n();
  const [request, setRequest] = useState(props.request);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(props.busy);
  const finish = useRef<(() => void) | undefined>(undefined);
  const actions: EnrolmentRequestActions = {
    onApprove: async (_entry, code) => {
      if (deferred) {
        setBusy(true);
        await new Promise<void>((resolve) => { finish.current = resolve; });
        setBusy(false);
      }
      return code === enrolmentAcceptedCode ? null : t(enrolmentWrongCodeKey);
    },
    onDeny: () => setDismissed(true),
    onStartMatch: (entry) => setRequest({ ...entry, match: enrolmentMatchChoices }),
    onConfirmMatch: () => setDismissed(true),
    onScan: scan ? () => undefined : null,
  };
  return (
    <div dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      {dismissed ? null : <EnrolmentRequest request={request} busy={busy} actions={actions} />}
      {deferred ? <Button data-testid={`${id}-resolve`} size="xs" onClick={() => finish.current?.()}>Finish approval</Button> : null}
    </div>
  );
}

export function EnrolmentRequestFixture() {
  const locale = useI18nStore((state) => state.locale);
  useLayoutEffect(() => {
    void useI18nStore.getState().setLocale(enrolmentFixtureLocale);
  }, []);

  if (locale !== enrolmentFixtureLocale) return null;

  return (
    <I18nProvider>
      <Tagger apply={tag} />
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {enrolmentRequestColumns.map((column) => (
          <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {column.map((state) => <RequestFrame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
