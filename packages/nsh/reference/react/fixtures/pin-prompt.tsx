import { useLayoutEffect, useState } from "react";

import { PinPrompt } from "@/components/chat/sharePages/received/PinPrompt";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";

import { pinPromptLocale, pinPromptPage, pinPromptStates, sharingOffMessage } from "../../../src/ui/pin-prompt.states";
import { Tag, Tagger } from "./tag";

function tagParts(root: HTMLElement) {
  for (const { id } of pinPromptStates) {
    const prompt = root.querySelector(`[data-testid="${id}"]`);
    prompt?.querySelector('[role="group"]')?.setAttribute("data-testid", `${id}-field`);
    prompt?.querySelectorAll("input").forEach((digit, index) => {
      digit.setAttribute("data-testid", `${id}-field-digit-${index + 1}`);
    });
    prompt?.querySelector("[data-spinner]")?.setAttribute("data-testid", `${id}-spinner`);
    prompt?.querySelector('[role="status"]')?.setAttribute("data-testid", `${id}-status`);
  }
}

export function PinPromptFixture() {
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    const fetchPage = globalThis.fetch;
    globalThis.fetch = (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
      const state = pinPromptStates.find(({ props }) => path === `/api/openchamber/received-pages/${props.receivedId}/open`);
      if (!state) return fetchPage(request, init);
      if (state.outcome === "pending") return new Promise(() => {});
      if (state.outcome === "failed") return Promise.resolve(Response.json({ error: "Fixture request failed" }, { status: 500 }));
      if (state.outcome === "sharing-off") {
        return Promise.resolve(Response.json({ error: sharingOffMessage, code: "enterprise_mode" }, { status: 403 }));
      }
      return Promise.resolve(Response.json(pinPromptPage(state)));
    };
    useI18nStore.setState({ locale: pinPromptLocale, dictionary: dict });
    setReady(true);
    return () => {
      globalThis.fetch = fetchPage;
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {pinPromptStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }} className={props.centered ? "text-sm" : "text-xs"}>
            <Tag id={id}>
              <PinPrompt {...props} onPage={() => undefined} onFailure={() => undefined} />
            </Tag>
          </div>
        ))}
        <Tagger apply={tagParts} />
      </div>
    </I18nProvider>
  );
}
