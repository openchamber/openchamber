import { useLayoutEffect, useState } from "react";

import { OpenCodePluginBanner } from "@/components/sections/extensions/OpenCodePluginBanner";
import { Toaster } from "@/components/ui/sonner";
import { openCodePluginNotice } from "@/lib/guests/opencode-plugin";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/uk";

import {
  openCodePluginBannerColumns,
  openCodePluginBannerStates,
  pluginBannerLocale,
  pluginConfigError,
  pluginConfigPath,
} from "../../../src/ui/open-code-plugin-banner.states";
import type { OpenCodePluginBannerState } from "../../../src/ui/open-code-plugin-banner.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, props } of openCodePluginBannerStates) {
    const banner = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!banner) continue;
    const add = banner.querySelector("button");
    banner.setAttribute("data-testid", props.notice?.kind === "offer" && !add ? `${id}-success` : id);
    add?.setAttribute("data-testid", `${id}-add`);
  }
  root.querySelector('[data-sonner-toast][data-type="error"]')?.setAttribute("data-testid", "open-code-plugin-banner-error");
}

function BannerFrame({ state }: { state: OpenCodePluginBannerState }) {
  const [added, setAdded] = useState<string | null>(null);
  const { id, width, direction, props: { guest, notice, busy } } = state;
  const shown = notice === null
    ? openCodePluginNotice({
        guest, active: guest.enabled !== false, added,
        plugins: {
          delivery: guest.enabled === false ? "none" : "file",
          globalConfigPath: pluginConfigPath,
          inGlobalConfig: [],
        },
      })
    : added === null ? notice : { kind: "added" as const, path: added };

  return (
    <div data-testid={`${id}-frame`} dir={direction ?? "ltr"} style={{ width }}>
      {shown && <OpenCodePluginBanner guest={guest} notice={shown} busy={busy} onAdded={setAdded} />}
    </div>
  );
}

export function OpenCodePluginBannerFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: pluginBannerLocale, dictionary: dict });
    const fetch = window.fetch;
    window.fetch = (input, init) => {
      const path = new URL(input instanceof Request ? input.url : input, location.href).pathname;
      if (path === "/api/guests") {
        return Promise.resolve(Response.json({ guests: [], unreadable: [], opencodePlugins: null }));
      }
      const match = /^\/api\/guests\/([^/]+)\/opencode-plugin\/global-config$/.exec(path);
      if (!match || init?.method !== "POST") return fetch(input, init);
      const response = openCodePluginBannerStates.find(({ props }) => props.guest.id === match[1])?.response;
      if (response === "pending") return new Promise<Response>(() => undefined);
      if (response === "invalid-config") {
        return Promise.resolve(Response.json({ error: "config-invalid", message: pluginConfigError }, { status: 409 }));
      }
      if (response === "failed") return Promise.resolve(new Response(null, { status: 500 }));
      return Promise.resolve(Response.json({ path: pluginConfigPath }));
    };
    setReady(true);
    return () => {
      window.fetch = fetch;
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {openCodePluginBannerColumns.map((column) => (
          <div key={column[0]?.id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {column.map((state) => <BannerFrame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
      <Toaster />
      <Tagger apply={tag} />
    </I18nProvider>
  );
}
