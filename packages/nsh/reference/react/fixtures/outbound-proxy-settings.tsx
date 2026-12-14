import * as React from "react";

import { OutboundProxySettings } from "@/components/sections/openchamber/OutboundProxySettings";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { invalidateSettingsCache } from "@/lib/persistence";

import {
  failingProxyUrl, initialPendingProxyUrl, outboundProxySettingsColumns, outboundProxySettingsStates, pendingProxyUrl,
} from "../../../src/ui/outbound-proxy-settings.states";
import type { OutboundProxySettingsState } from "../../../src/ui/outbound-proxy-settings.states";

const mountOrder = [
  ...outboundProxySettingsStates.filter(({ setting }) => !setting.saving),
  ...outboundProxySettingsStates.filter(({ setting }) => setting.saving),
];

function ProxyFrame({ state, onReady }: { state: OutboundProxySettingsState; onReady: () => void }) {
  const frame = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const form = frame.current?.querySelector("form");
    const input = form?.querySelector("input");
    const save = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    const status = form?.querySelector('[role="status"]');
    if (!form || !input || !save || !status) return;

    form.setAttribute("data-testid", state.id);
    input.setAttribute("data-testid", `${state.id}-input`);
    input.labels?.item(0)?.setAttribute("data-testid", `${state.id}-label`);
    save.setAttribute("data-testid", `${state.id}-save`);
    const tagStatus = () => {
      if (status.textContent) status.setAttribute("data-testid", `${state.id}-status`);
      else status.removeAttribute("data-testid");
    };
    const statusObserver = new MutationObserver(tagStatus);
    statusObserver.observe(status, { subtree: true, childList: true, characterData: true });

    const { setting, initialSubmitError } = state;
    if (setting.saved === null && !setting.loadFailed) return () => statusObserver.disconnect();
    let edited = false;
    let submitted = false;
    const observer = new MutationObserver(() => {
      if (setting.loadFailed) {
        if (!status.textContent) return;
      } else {
        if (!edited) {
          if (input.disabled) return;
          edited = true;
          if (input.value !== setting.draft) {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, setting.draft);
            input.dispatchEvent(new Event("input", { bubbles: true }));
          }
        }
        if (setting.saving || initialSubmitError) {
          if (!submitted && !save.disabled) {
            submitted = true;
            form.requestSubmit(save);
          }
          if (setting.saving ? !input.disabled : !status.textContent) return;
        }
      }
      observer.disconnect();
      onReady();
    });
    observer.observe(form, { subtree: true, childList: true, characterData: true, attributeFilter: ["disabled"] });
    return () => {
      observer.disconnect();
      statusObserver.disconnect();
    };
  }, [onReady, state]);

  return (
    <div ref={frame} data-testid={`${state.id}-frame`} className="@container" dir={state.direction} style={{ width: state.width }}>
      <OutboundProxySettings />
    </div>
  );
}

function ProxyFrames() {
  const [selected] = React.useState(() => {
    const requested = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
    return outboundProxySettingsStates.find(({ id }) => id === requested);
  });
  const columns = selected ? [[selected]] : outboundProxySettingsColumns;
  const states = selected ? [selected] : mountOrder;
  const [mounted, setMounted] = React.useState(0);
  const next = React.useRef(0);
  const advance = React.useCallback(() => {
    invalidateSettingsCache();
    next.current += 1;
    setMounted(next.current);
  }, []);

  React.useLayoutEffect(() => {
    let active = true;
    const frames = selected ? [selected] : mountOrder;
    const fetch = window.fetch;
    const isolateWrite = (event: Event) => event.stopImmediatePropagation();
    if (!selected) window.addEventListener("openchamber:settings-synced", isolateWrite, true);
    window.fetch = async (input, init) => {
      const request = new URL(input instanceof Request ? input.url : input, location.href);
      if (request.pathname !== "/api/config/settings") return fetch(input, init);
      if (init?.method === "PUT") {
        const body: { outboundProxyUrl?: unknown } | null = JSON.parse(String(init.body));
        const outboundProxyUrl = body?.outboundProxyUrl;
        if (String(outboundProxyUrl) !== outboundProxyUrl) return new Response(null, { status: 400 });
        if (outboundProxyUrl === pendingProxyUrl || outboundProxyUrl === initialPendingProxyUrl) {
          return new Promise<Response>(() => {});
        }
        if (outboundProxyUrl === failingProxyUrl) return new Response(null, { status: 500 });
        return Response.json({ outboundProxyUrl: outboundProxyUrl ? new URL(outboundProxyUrl).origin : "" });
      }
      const state = frames[next.current - 1];
      if (!state || state.setting.loadFailed) return new Response(null, { status: 503 });
      if (state.setting.saved === null) {
        queueMicrotask(() => { if (active) advance(); });
        return new Promise<Response>(() => {});
      }
      return Response.json({ outboundProxySupported: true, outboundProxyUrl: state.setting.saved });
    };

    const locale = new URLSearchParams(location.search).get("locale") === "en" ? "en" : "de";
    void useI18nStore.getState().applyProfileLocale(locale).then(() => { if (active) advance(); });
    return () => {
      active = false;
      window.fetch = fetch;
      window.removeEventListener("openchamber:settings-synced", isolateWrite, true);
    };
  }, [advance, selected]);

  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16, width: "max-content" }}>
      {columns.map((column) => (
        <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
          {column.filter((state) => states.indexOf(state) < mounted).map((state) => (
            <ProxyFrame key={state.id} state={state} onReady={advance} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function OutboundProxySettingsFixture() {
  return <I18nProvider><ProxyFrames /></I18nProvider>;
}
