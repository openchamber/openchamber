import { useLayoutEffect, useRef } from "react";

import { ContactChoice } from "@/components/chat/sharePages/ContactChoice";
import { Toaster } from "@/components/ui/sonner";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import {
  contactChoiceCallId,
  contactChoiceError,
  contactChoiceLocale,
  contactChoiceRefusal,
  contactChoiceSessionId,
  contactChoiceStates,
  contactChoiceToastId,
  convertedContactChoiceGroup,
} from "../../../src/ui/contact-choice.states";
import { Tagger } from "./tag";

const route = (recipientId: string) =>
  `/api/openchamber/sessions/${contactChoiceSessionId}/share-pages/${contactChoiceCallId}/recipients/${recipientId}/contact`;

function tagContactChoice(root: HTMLElement) {
  for (const { id } of contactChoiceStates) {
    const choice = root.querySelector(`[data-testid="${id}-frame"] > div`);
    choice?.setAttribute("data-testid", id);
    choice?.querySelector("button")?.setAttribute("data-testid", `${id}-use-link`);
    choice?.querySelector("[data-spinner]")?.setAttribute("data-testid", `${id}-spinner`);
  }
  root.querySelectorAll("[data-sonner-toast]").forEach((toast, index, list) => {
    const position = list.length - index - 1;
    const id = position === 0 ? contactChoiceToastId : `${contactChoiceToastId}-${position}`;
    toast.setAttribute("data-testid", id);
    for (const [selector, part] of [
      ["[data-icon]", "icon"],
      ["[data-title]", "title"],
      ["[data-description]", "description"],
      ["[data-button]:not([data-cancel])", "action"],
      ["[data-close-button]", "close"],
    ]) {
      toast.querySelector(selector)?.setAttribute("data-testid", `${id}-${part}`);
    }
  });
}

export function ContactChoiceFixture() {
  const rows = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: contactChoiceLocale, dictionary: french });

    const fetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const state = contactChoiceStates.find(({ recipient }) => url.pathname === route(recipient.recipientId));
      if (!state || url.origin !== location.origin) return fetch(input, init);
      if (init?.method !== "POST" || init.body !== JSON.stringify({ action: "use-link" })) {
        return Response.json({ error: "Unexpected fixture request" }, { status: 400 });
      }
      if (state.outcome === "pending") return new Promise(() => {});
      if (state.outcome === "turned-off") {
        return Response.json({ error: contactChoiceRefusal, code: "enterprise_mode" }, { status: 403 });
      }
      if (state.outcome === "error") return Response.json({ error: contactChoiceError }, { status: 500 });
      return Response.json(convertedContactChoiceGroup(state.recipient));
    };

    for (const { id, initialBusy } of contactChoiceStates) {
      if (initialBusy) rows.current?.querySelector<HTMLButtonElement>(`[data-testid="${id}-frame"] button`)?.click();
    }

    return () => {
      globalThis.fetch = fetch;
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  return (
    <I18nProvider>
      <div ref={rows} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {contactChoiceStates.map(({ id, width, direction, recipient }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <ContactChoice
              sessionId={contactChoiceSessionId}
              callId={contactChoiceCallId}
              recipient={recipient}
              onGroup={() => undefined}
              onTurnedOff={() => undefined}
            />
          </div>
        ))}
      </div>
      <Toaster />
      <Tagger apply={tagContactChoice} />
    </I18nProvider>
  );
}
