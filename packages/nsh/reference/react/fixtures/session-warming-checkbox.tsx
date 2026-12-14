import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useRef, useState } from "react";

import { SessionWarmingCheckbox } from "@/components/sections/openchamber/SessionWarmingCheckbox";
import { I18nProvider } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";
import { useI18nStore } from "@/lib/i18n/store";
import { opencodeClient } from "@/lib/opencode/client";
import type { Config } from "@/lib/opencode/model";

import { sessionWarmingCheckboxLocale, sessionWarmingCheckboxStates } from "../../../src/ui/session-warming-checkbox.states";
import type { SessionWarmingCheckboxState } from "../../../src/ui/session-warming-checkbox.states";
import { PortalsInFixture } from "./portals";

async function readConfig(read: SessionWarmingCheckboxState["read"]): Promise<Config> {
  switch (read) {
    case "pending": return new Promise(() => {});
    case "error": throw new Error("Session warming read rejected by fixture");
    case "absent": return {};
    case "off": return { warming: false };
    case "on": return { warming: true };
  }
}

function tagControls() {
  const popup = document.querySelector('[data-slot="tooltip-content"][data-open]');
  for (const { id } of sessionWarmingCheckboxStates) {
    const row = document.querySelector(`[data-testid="${id}-frame"] [data-settings-item="sessions.warming"]`);
    row?.setAttribute("data-testid", id);
    row?.querySelector('[role="checkbox"]')?.setAttribute("data-testid", `${id}-checkbox`);
    const indicator = row?.querySelector('[role="checkbox"] > span');
    if (indicator?.hasAttribute("data-checked")) indicator.setAttribute("data-testid", `${id}-checkbox-mark`);
    else indicator?.removeAttribute("data-testid");
    const hint = row?.querySelector<HTMLButtonElement>('[data-slot="tooltip-trigger"]');
    hint?.setAttribute("data-testid", `${id}-info`);
    if (hint?.getAttribute("aria-expanded") === "true") popup?.setAttribute("data-testid", `${id}-tooltip`);
  }
}

export function SessionWarmingCheckboxFixture() {
  const [ready, setReady] = useState(false);
  const rejectSave = useRef(false);

  useLayoutEffect(() => {
    const before = useI18nStore.getState();
    useI18nStore.setState({ locale: sessionWarmingCheckboxLocale, dictionary: dict, loadingLocale: null });
    const getConfig = opencodeClient.getConfig;
    const fetch = window.fetch;
    const reads = sessionWarmingCheckboxStates.map(({ read }) => read).values();
    opencodeClient.getConfig = () => readConfig(reads.next().value ?? "error");
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : input.toString();
      const method = input instanceof Request ? input.method : init?.method;
      if (new URL(url, window.location.href).pathname === "/api/config/warming" && method === "PUT") {
        return Promise.resolve(new Response(null, { status: rejectSave.current ? 500 : 204 }));
      }
      return fetch(input, init);
    };

    const observer = new MutationObserver(tagControls);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-expanded", "data-checked", "data-open"],
    });
    setReady(true);

    return () => {
      observer.disconnect();
      opencodeClient.getConfig = getConfig;
      window.fetch = fetch;
      useI18nStore.setState(before);
    };
  }, []);

  if (!ready) return null;

  return (
    <I18nProvider>
      <PortalsInFixture />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {sessionWarmingCheckboxStates.map(({ id, width, direction, rejectSave: rejects }) => (
          <div
            key={id}
            dir={direction}
            data-testid={`${id}-frame`}
            style={{ width }}
            onClickCapture={() => { rejectSave.current = rejects === true; }}
            onKeyDownCapture={() => { rejectSave.current = rejects === true; }}
          >
            <DirectionProvider direction={direction}>
              <SessionWarmingCheckbox />
            </DirectionProvider>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
