import { useLayoutEffect, useState } from "react";

import { MobileAppSettings } from "@/components/sections/openchamber/MobileAppSettings";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { mobileAppSettingsStates } from "../../../src/ui/mobile-app-settings.states";
import { PortalsInFixture } from "./portals";

const VALUES = ["off", "working", "always"] as const;

export const mobileAppSettingsFixtures = mobileAppSettingsStates.map((state) => {
  function tag(root: HTMLElement) {
    for (const popup of document.querySelectorAll('[data-slot="tooltip-content"][data-ending-style]')) {
      popup.removeAttribute("data-testid");
    }

    for (const { id } of state.frames) {
      const section = root.querySelector(`[data-testid="${id}-frame"] > section`);
      if (!section) continue;

      section.setAttribute("data-testid", id);
      section.querySelector('[data-settings-item="general.keep-screen-awake"]')?.setAttribute("data-testid", `${id}-row`);
      const group = section.querySelector('[role="group"]');
      group?.setAttribute("data-testid", `${id}-choices`);
      group?.querySelectorAll('button[aria-pressed]').forEach((button, index) => {
        const value = VALUES[index];
        if (value) button.setAttribute("data-testid", `${id}-${value}`);
      });

      const trigger = section.querySelector('button[data-slot="tooltip-trigger"]');
      trigger?.setAttribute("data-testid", `${id}-info`);
      const popup = document.querySelector<HTMLElement>('[data-slot="tooltip-content"]:not([data-ending-style])');
      if (trigger?.getAttribute("aria-expanded") === "true") {
        popup?.setAttribute("data-testid", `${id}-hint`);
      }
    }
  }

  function Content() {
    const { locale } = useI18n();
    useLayoutEffect(() => {
      const root = document.getElementById("fixture");
      if (!root) return;
      const update = () => tag(root);
      const observer = new MutationObserver(update);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["aria-expanded", "data-ending-style"],
      });
      update();
      return () => observer.disconnect();
    }, []);

    return (
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {state.frames.map(({ id, width }) => (
          <div key={id} dir={state.direction} data-testid={`${id}-frame`} style={{ width, containerType: "inline-size" }}>
            {locale === state.locale && <MobileAppSettings />}
          </div>
        ))}
      </div>
    );
  }

  function MobileAppSettingsFixture() {
    const [ready, setReady] = useState(false);

    useLayoutEffect(() => {
      const capacitor = Object.getOwnPropertyDescriptor(window, "Capacitor");
      const previous = useUIStore.getState().mobileKeepScreenAwake;
      Object.defineProperty(window, "Capacitor", {
        configurable: true,
        value: { isNativePlatform: () => state.props.canKeepScreenAwake === true, getPlatform: () => "ios" },
      });
      useUIStore.setState({ mobileKeepScreenAwake: state.value });
      void useI18nStore.getState().setLocale(state.locale);
      setReady(true);

      return () => {
        useUIStore.setState({ mobileKeepScreenAwake: previous });
        if (capacitor) Object.defineProperty(window, "Capacitor", capacitor);
        else Reflect.deleteProperty(window, "Capacitor");
      };
    }, []);

    return ready ? (
      <I18nProvider>
        <Content />
        <PortalsInFixture />
      </I18nProvider>
    ) : null;
  }

  return [state.id, MobileAppSettingsFixture] as const;
});
