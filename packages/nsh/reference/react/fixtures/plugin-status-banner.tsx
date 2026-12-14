import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { PluginStatusBanner } from "@/components/sections/plugins/PluginStatusBanner";
import { Toaster } from "@/components/ui/sonner";
import { PluginStoreContext } from "@/hooks/usePluginPageStore";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { createPluginsStore, getPluginsScopeKey, getPluginUpdateKey } from "@/stores/usePluginsStore";

import {
  BANNER_LOCALE, BANNER_NAME, pluginStatusBannerColumns, pluginStatusBannerStates, RETRIED_RUNTIME, UPDATE_ERROR,
} from "../../../src/ui/plugin-status-banner.states";
import type { PluginStatusBannerState } from "../../../src/ui/plugin-status-banner.states";
import { Tagger } from "./tag";

const directory = () => "/config";

function Frame({ state }: { state: PluginStatusBannerState }) {
  const { id, width, direction, target, runtime, packageUpdate } = state;
  const [page] = useState(() => {
    const store = createPluginsStore(directory, true);
    const scope = getPluginsScopeKey(directory());
    store.setState({
      runtime: runtime.kind === "ready" ? { ...runtime, scope }
        : runtime.kind === "failed" ? { kind: "failed", scope } : { kind: "idle" },
      packageUpdates: target?.kind === "package" && packageUpdate
        ? { [getPluginUpdateKey(scope, target.target)]: packageUpdate } : {},
      loadRuntime: async () => {
        store.setState({ runtime: { ...RETRIED_RUNTIME, scope } });
        return true;
      },
      updatePackage: async (spec) => {
        const key = getPluginUpdateKey(scope, spec);
        if (state.updateResult === "pending") {
          store.setState({ packageUpdates: { [key]: { kind: "running" } } });
          return new Promise<boolean>(() => {});
        }
        if (state.updateResult === "failed") {
          store.setState({ packageUpdates: { [key]: { kind: "failed", error: UPDATE_ERROR } } });
          return false;
        }
        store.setState({ runtime: { ...RETRIED_RUNTIME, scope }, packageUpdates: {} });
        return true;
      },
    });
    return { store, directory };
  });
  return (
    <div data-testid={`${id}-frame`} dir={direction} style={{ width }}>
      <PluginStoreContext.Provider value={page}>
        <PluginStatusBanner target={target} name={BANNER_NAME} />
      </PluginStoreContext.Provider>
    </div>
  );
}

function tagBanners(root: HTMLElement) {
  const tagParagraphs = (tile: Element, id: string, parts: readonly string[]) => {
    const paragraphs = tile.querySelectorAll(":scope > div > p");
    for (const [index, part] of parts.entries()) paragraphs[index]?.setAttribute("data-testid", `${id}-${part}`);
  };
  for (const { id } of pluginStatusBannerStates) {
    const banner = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!banner) continue;
    banner.setAttribute("data-testid", id);
    if (banner.classList.contains("flex-col")) {
      const load = banner.firstElementChild;
      if (load) {
        load.setAttribute("data-testid", `${id}-load`);
        tagParagraphs(load, `${id}-load`, ["title", "description", "reference"]);
      }
      const update = banner.children[1];
      if (!update) continue;
      update.setAttribute("data-testid", `${id}-update`);
      update.querySelector("button")?.setAttribute("data-testid", `${id}-install`);
      update.querySelector("[data-spinner]")?.setAttribute("data-testid", `${id}-spinner`);
      tagParagraphs(update, id, ["update-title", "update-description", "update-error", "update-detail"]);
    } else {
      banner.querySelector("button")?.setAttribute("data-testid", `${id}-retry`);
      tagParagraphs(banner, id, ["title", "description"]);
    }
  }
}

function Banners() {
  const { locale, setLocale } = useI18n();
  useEffect(() => { void setLocale(BANNER_LOCALE); }, [setLocale]);
  if (locale !== BANNER_LOCALE) return null;
  return (
    <>
      <Tagger apply={tagBanners} />
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {pluginStatusBannerColumns.map((column) => (
          <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {column.map((state) => <Frame key={state.id} state={state} />)}
          </div>
        ))}
      </div>
      {createPortal(<Toaster />, document.body)}
    </>
  );
}

export function PluginStatusBannerFixture() {
  return <I18nProvider><Banners /></I18nProvider>;
}
