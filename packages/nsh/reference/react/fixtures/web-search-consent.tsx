import { useLayoutEffect, useState } from "react";

import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { WebSearchConsentCard, WebSearchConsentDock } from "@/components/chat/WebSearchConsent";
import { I18nProvider } from "@/lib/i18n";

import { WEB_SEARCH_CONSENT_OFFLINE_PARAM, webSearchConsentForm, webSearchConsentStates } from "../../../src/ui/web-search-consent.states";
import { Tag, Tagger } from "./tag";

const offline = new URLSearchParams(location.search).get(WEB_SEARCH_CONSENT_OFFLINE_PARAM) === "true";

const tagButtons = (root: HTMLElement) => {
  for (const { id, consent } of webSearchConsentStates) {
    const panel = root.querySelector(`[data-testid="${id}"]`);
    if (!panel) continue;
    const buttons = Array.from(panel.querySelectorAll("button"));
    consent.options.forEach((option, index) => buttons[index]?.setAttribute("data-testid", `${id}-option-${option.value}`));
    buttons[consent.options.length]?.setAttribute("data-testid", `${id}-not-now`);
  }
};

export function WebSearchConsentFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    useConnectionRecoveryStore.setState({ actionsUnavailable: offline });
    setReady(true);
  }, []);
  if (!ready) return null;
  return (
    <I18nProvider>
      <Tagger apply={tagButtons} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {webSearchConsentStates.map(({ id, width, direction, kind, consent }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ position: "relative", width }} data-composer-bound="">
            <Tag id={id}>
              {kind === "card"
                ? <WebSearchConsentCard form={webSearchConsentForm(id)} consent={consent} />
                : <WebSearchConsentDock form={webSearchConsentForm(id)} consent={consent} />}
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
