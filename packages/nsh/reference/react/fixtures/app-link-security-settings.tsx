import { useState } from "react";

import { AppLinkSecuritySettings } from "@/components/sections/openchamber/AppLinkSecuritySettings";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { dict as english } from "@/lib/i18n/messages/en";
import { useAppLinkTrustStore } from "@/stores/appLinkTrustStore";

import { appLinkSecuritySettingsCase } from "../../../src/ui/app-link-security-settings.states";
import type { AppLinkSecuritySettingsFixtureCase } from "../../../src/ui/app-link-security-settings.states";
import { Tagger } from "./tag";

function Fixture({ fixtureCase }: { fixtureCase: AppLinkSecuritySettingsFixtureCase }) {
  const [state] = useState(() => {
    const state = appLinkSecuritySettingsCase(fixtureCase);
    useAppLinkTrustStore.persist.setOptions({ name: "app-link-security-settings-fixture" });
    useAppLinkTrustStore.setState({ trustedSchemes: [...state.trustedSchemes] });
    useI18nStore.setState({ locale: state.locale, dictionary: state.locale === "ar" ? arabic : english });
    return state;
  });
  const tagParts = (root: HTMLElement) => {
    for (const { id } of state.frames) {
      const section = root.querySelector(`[data-testid="${id}-frame"] section`);
      section?.querySelector("h2")?.setAttribute("data-testid", `${id}-title`);
      section?.querySelector(".typography-settings-description")?.setAttribute("data-testid", `${id}-description`);
      const list = section?.querySelector('[data-settings-item="general.app-links"]');
      list?.setAttribute("data-testid", id);
      for (const row of list?.children ?? []) {
        if (row.tagName === "P") {
          row.setAttribute("data-testid", `${id}-empty`);
          continue;
        }
        const scheme = row.firstElementChild?.textContent?.slice(0, -3);
        row.setAttribute("data-testid", `${id}-row-${scheme}`);
        row.querySelector("button")?.setAttribute("data-testid", `${id}-remove-${scheme}`);
      }
    }
  };
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        <Tagger apply={tagParts} />
        {state.frames.map(({ id, width, direction }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <AppLinkSecuritySettings />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}

export function AppLinkSecuritySettingsFixture() {
  return <Fixture fixtureCase="populated" />;
}

export function AppLinkSecuritySettingsEmptyFixture() {
  return <Fixture fixtureCase="empty" />;
}

export function AppLinkSecuritySettingsTranslatedFixture() {
  return <Fixture fixtureCase="translated" />;
}
