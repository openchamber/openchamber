import { useLayoutEffect } from "react";

import { AboutUpdateBanners } from "@/components/sections/openchamber/AboutUpdateBanners";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";

import { aboutUpdateBannersStates, describeOfferedVersion } from "../../../src/ui/about-update-banners.states";
import { Tagger } from "./tag";

function tagBanners(root: HTMLElement) {
  for (const { id, props } of aboutUpdateBannersStates) {
    const banners = root.querySelector(`[data-testid="${id}-frame"] > div`);
    if (!banners) continue;
    banners.setAttribute("data-testid", id);
    const parts = [props.main && "main", props.remoteHost && "remote", props.appDownload && "download"].filter(Boolean);
    parts.forEach((part, index) => {
      const banner = banners.children[index];
      banner?.setAttribute("data-testid", `${id}-${part}`);
      banner?.querySelector(":scope > svg")?.setAttribute("data-testid", `${id}-${part}-icon`);
      banner?.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-${part}-action`);
    });
  }
}

function ignoreAction() {}

export function AboutUpdateBannersFixture() {
  useLayoutEffect(() => {
    const { locale, dictionary } = useI18nStore.getState();
    useI18nStore.setState({ locale: "fr", dictionary: french });
    const open = window.open;
    window.open = () => null;
    return () => {
      useI18nStore.setState({ locale, dictionary });
      window.open = open;
    };
  }, []);

  return (
    <I18nProvider>
      <Tagger apply={tagBanners} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {aboutUpdateBannersStates.map(({ id, width, direction, props: { main, remoteHost, appDownload } }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <AboutUpdateBanners
              main={main && { ...main, onUpdate: ignoreAction }}
              remoteHost={remoteHost && { ...remoteHost, onUpdate: ignoreAction }}
              appDownload={appDownload}
              describeVersion={describeOfferedVersion}
            />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
