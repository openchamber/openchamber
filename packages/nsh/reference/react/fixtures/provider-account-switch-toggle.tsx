import { useLayoutEffect, useRef, useState } from "react";

import { ProviderAccountSwitchToggle } from "@/components/sections/providers/ProviderAccountSwitchToggle";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/fr";

import {
  providerAccountSwitchToggleLocale,
  providerAccountSwitchToggleStates,
  type ProviderAccountSwitchToggleState,
} from "../../../src/ui/provider-account-switch-toggle.states";

const routePrefix = "/api/config/provider-account-switch/";

function installFixtureResponses() {
  const fetch = window.fetch;
  const byProvider = new Map(providerAccountSwitchToggleStates.map(({ props }) => [props.providerId, props]));
  const failed = new Set<string>();
  const waiting = new Promise<Response>(() => {});

  window.fetch = async (input, init) => {
    const request = input instanceof Request ? input : new Request(new URL(input, location.href), init);
    const path = new URL(request.url).pathname;
    const providerId = path.startsWith(routePrefix) ? decodeURIComponent(path.slice(routePrefix.length)) : "";
    const state = byProvider.get(providerId);
    if (!state) return fetch.call(window, input, init);

    if (request.method === "GET") {
      if (state.enabled != null) return Response.json({ enabled: state.enabled });
      return state.error ? new Response(null, { status: 503 }) : waiting;
    }

    if (request.method === "PUT") {
      if (state.pending) return waiting;
      if (state.error && !failed.has(providerId)) {
        failed.add(providerId);
        return new Response(null, { status: 503 });
      }
      const { enabled } = await request.json();
      return Response.json({ enabled });
    }

    return new Response(null, { status: 405 });
  };
  return () => { window.fetch = fetch; };
}

function ToggleState({ state }: { state: ProviderAccountSwitchToggleState }) {
  const { id, width, direction, props } = state;
  const frame = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    let seedWrite = props.pending || (props.error && props.enabled != null);
    const tag = () => {
      const row = frame.current?.querySelector<HTMLElement>(':scope > [role="button"]');
      if (!row) return;
      row.dataset.testid = id;
      const box = row.querySelector('[role="checkbox"]');
      box?.setAttribute("data-testid", `${id}-checkbox`);
      const mark = box?.querySelector("svg");
      if (mark && box?.getAttribute("aria-checked") === "true") mark.setAttribute("data-testid", `${id}-checkbox-mark`);
      else mark?.removeAttribute("data-testid");

      const labels = row.lastElementChild;
      const label = labels?.querySelector(":scope > div > span:first-child");
      const description = labels?.querySelector(":scope > span");
      label?.setAttribute("data-testid", `${id}-label`);
      description?.setAttribute("data-testid", `${id}-description`);

      const info = labels?.querySelector("button");
      info?.setAttribute("data-testid", `${id}-info`);
      if (info?.getAttribute("aria-expanded") === "true") {
        const key = props.borrows ? "settings.providers.accounts.borrowOnLimitInfo" : "settings.providers.accounts.switchOnLimitInfo";
        const popup = [...document.querySelectorAll('[data-slot="tooltip-content"][data-open]')]
          .find((element) => element.textContent === dict[key]);
        popup?.setAttribute("data-testid", `${id}-info-tooltip`);
      }

      if (seedWrite && row.getAttribute("aria-disabled") !== "true") {
        seedWrite = false;
        row.click();
      }
    };

    const observer = new MutationObserver(tag);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-disabled", "aria-checked", "aria-expanded", "data-open"],
    });
    tag();
    return () => observer.disconnect();
  }, [id, props]);

  return (
    <div ref={frame} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <ProviderAccountSwitchToggle
        providerId={props.providerId}
        directory={props.directory}
        accountCount={props.accountCount}
        borrows={props.borrows}
      />
    </div>
  );
}

export function ProviderAccountSwitchToggleFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    const restoreFetch = installFixtureResponses();
    useI18nStore.setState({ locale: providerAccountSwitchToggleLocale, dictionary: dict });
    setReady(true);
    return () => {
      restoreFetch();
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "96px 16px 16px" }}>
        {ready && providerAccountSwitchToggleStates.map((state) => <ToggleState key={state.id} state={state} />)}
      </div>
    </I18nProvider>
  );
}
