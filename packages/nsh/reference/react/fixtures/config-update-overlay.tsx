import { useEffect, useState } from "react";

import { ConfigUpdateOverlay } from "@/components/ui/ConfigUpdateOverlay";
import { finishConfigUpdate, startConfigUpdate } from "@/lib/configUpdate";
import { formatMessage, LOCALES } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/ar";
import { I18nContext, type I18nContextValue } from "@/lib/i18n/react-context";
import { LOCALE_LABEL_KEYS } from "@/lib/i18n/runtime";

import { configUpdateOverlayStates, longUpdateMessage } from "../../../src/ui/config-update-overlay.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const i18n: I18nContextValue = {
  locale: "ar",
  direction: "rtl",
  locales: LOCALES,
  setLocale: () => {},
  label: (locale) => formatMessage(dict, LOCALE_LABEL_KEYS[locale]),
  t: (key, params) => formatMessage(dict, key, params),
};

function tagOverlays(root: HTMLElement) {
  for (const { id } of configUpdateOverlayStates) {
    root.querySelector(`[data-testid="${id}-frame"] > .fixed`)?.setAttribute("data-testid", id);
  }
}

export function ConfigUpdateOverlayFixture() {
  const [updating, setUpdating] = useState(false);
  useEffect(() => {
    let pending = 0;
    const start = () => {
      pending++;
      startConfigUpdate(longUpdateMessage);
      setUpdating(true);
    };
    const finish = () => {
      if (pending === 0) return;
      pending--;
      finishConfigUpdate();
      setUpdating(pending > 0);
    };
    if (new URLSearchParams(location.search).get("state") !== "config-update-overlay-idle") start();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "F8") finish();
      if (event.key === "F9") start();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      for (; pending > 0; pending--) finishConfigUpdate();
    };
  }, []);

  return (
    <LogoProviders>
      <I18nContext.Provider value={i18n}>
        <div className="flex w-fit flex-col items-start gap-3 bg-background p-4">
          <Tagger apply={tagOverlays} />
          {configUpdateOverlayStates.map(({ id, width, height, direction, isUpdating }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, height, contain: "layout" }}>
              {isUpdating || !updating ? <ConfigUpdateOverlay /> : null}
            </div>
          ))}
        </div>
      </I18nContext.Provider>
    </LogoProviders>
  );
}
