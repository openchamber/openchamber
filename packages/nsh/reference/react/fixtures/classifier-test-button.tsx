import { useLayoutEffect, useRef } from "react";

import { ClassifierTestButton } from "@/components/sections/classification/ClassifierTestButton";
import { ClassificationTarget } from "@/components/sections/classification/classification-target";
import { formatMessage, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { I18nContext } from "@/lib/i18n/react-context";
import { LOCALES, LOCALE_LABEL_KEYS } from "@/lib/i18n/runtime";
import { useRoutingStore } from "@/stores/useRoutingStore";

import {
  classifierTestButtonColumns,
  classifierTestButtonDirectory,
  classifierTestButtonGap,
  classifierTestButtonLocale,
  classifierTestButtonStates,
  classifierTestButtonWidth,
} from "../../../src/ui/classifier-test-button.states";

const outcomes = new Map(classifierTestButtonStates.map(({ id, outcome }) => [classifierTestButtonDirectory(id), outcome]));

export function ClassifierTestButtonFixture() {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const fetch = window.fetch;
    window.fetch = (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      if (request.method !== "POST" || (path !== "/api/routing/classifier/test" && path !== "/api/config/machine-classification/classifier/test")) {
        return fetch(input, init);
      }
      const directory = request.headers.get("x-opencode-directory");
      const outcome = outcomes.get(directory === null ? undefined : decodeURIComponent(directory));
      if (!outcome) return fetch(input, init);
      if (outcome.kind === "running") return new Promise(() => {});
      if (outcome.kind === "failed") return Promise.resolve(Response.json({ error: outcome.error }, { status: 503 }));
      return Promise.resolve(Response.json(outcome.result));
    };

    const observer = new MutationObserver(() => {
      for (const { id } of classifierTestButtonStates) {
        const status = root.current?.querySelector(`[data-testid="${id}"] [role="status"]`);
        if (status?.textContent) status.setAttribute("data-testid", `${id}-report`);
        else status?.removeAttribute("data-testid");
      }
    });
    for (const { id, started } of classifierTestButtonStates) {
      const unit = root.current?.querySelector(`[data-testid="${id}-frame"] > div`);
      unit?.setAttribute("data-testid", id);
      const button = unit?.querySelector("button");
      const status = unit?.querySelector("[role='status']");
      button?.setAttribute("data-testid", `${id}-button`);
      if (status) observer.observe(status, { childList: true, characterData: true, subtree: true });
      if (started) button?.click();
    }

    return () => {
      observer.disconnect();
      window.fetch = fetch;
    };
  }, []);

  const setLocale = useI18nStore((state) => state.setLocale);
  return (
    <I18nContext.Provider value={{
      locale: classifierTestButtonLocale,
      direction: "ltr",
      locales: LOCALES,
      setLocale,
      label: (locale) => formatMessage(french, LOCALE_LABEL_KEYS[locale]),
      t: (key, params) => formatMessage(french, key, params),
    }}>
      <div ref={root} lang={classifierTestButtonLocale} dir="ltr" style={{ display: "flex", gap: classifierTestButtonGap, padding: 16 }}>
        {classifierTestButtonColumns.map((column) => (
          <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: classifierTestButtonGap }}>
            {column.map(({ id, width, direction, disabled, savedCustom, draft }) => (
              <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width: width ?? classifierTestButtonWidth }}>
                <ClassificationTarget.Provider value={{ store: useRoutingStore, directory: classifierTestButtonDirectory(id) }}>
                  <ClassifierTestButton disabled={disabled} savedCustom={savedCustom} draft={draft === undefined ? undefined : () => draft} />
                </ClassificationTarget.Provider>
              </div>
            ))}
          </div>
        ))}
      </div>
    </I18nContext.Provider>
  );
}
