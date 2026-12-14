import { useEffect, useState } from "react";

import { RegistryBanner } from "@/components/sections/plugins/RegistryBanner";
import { Toaster } from "@/components/ui/sonner";
import { PluginStoreContext } from "@/hooks/usePluginPageStore";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { createPluginsStore } from "@/stores/usePluginsStore";

import { registryBannerColumns, registryBannerInfo, registryBannerLocale, registryBannerStates } from "../../../src/ui/registry-banner.states";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id } of registryBannerStates) {
    const banner = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!banner) continue;
    banner.setAttribute("data-testid", id);
    banner.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-icon`);
    banner.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-action`);
    const paragraphs = banner.querySelectorAll(":scope > div > p");
    if (paragraphs.length === 2) paragraphs[0].setAttribute("data-testid", `${id}-title`);
    paragraphs[paragraphs.length - 1]?.setAttribute("data-testid", `${id}-description`);
  }
}

export function RegistryBannerFixture() {
  const [ready, setReady] = useState(false);
  const [result] = useState(() => new URLSearchParams(location.search).get("result"));
  const [page] = useState(() => {
    const directory = () => null;
    const store = createPluginsStore(directory, true);
    store.setState({
      registryInfo: registryBannerInfo,
      updateToLatest: () => {
        const answer = new URLSearchParams(location.search).get("result");
        if (answer === "success" || answer === "failure") return Promise.resolve({ ok: answer === "success" });
        return new Promise(() => undefined);
      },
    });
    return { store, directory };
  });
  useEffect(() => {
    void useI18nStore.getState().setLocale(registryBannerLocale).then(setReady);
  }, []);

  if (!ready) return null;
  return (
    <I18nProvider>
      <PluginStoreContext.Provider value={page}>
        <Tagger apply={tag} />
        <div className="flex items-start gap-3 p-4">
          {registryBannerColumns.map((column) => (
            <div key={column[0]?.id} className="flex flex-col items-start gap-3">
              {column.map(({ id, width, direction }) => (
                <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
                  <RegistryBanner entryId={`${id}-entry`} registryKey={id} />
                </div>
              ))}
            </div>
          ))}
        </div>
        {result ? <Toaster /> : null}
      </PluginStoreContext.Provider>
    </I18nProvider>
  );
}
