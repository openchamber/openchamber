import { useLayoutEffect, useState } from "react";

import { MobileInstancesSurface } from "@/apps/MobileInstancesSurface";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict } from "@/lib/i18n/messages/de";

import {
  mobileInstancesSurfaceHeight,
  mobileInstancesSurfaceLocale,
  mobileInstancesSurfaceStates,
} from "../../../src/ui/mobile-instances-surface.states";

const savedConnectionsKey = "openchamber.mobile.connections.v1";
const noop = () => undefined;

export function MobileInstancesSurfaceFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previousConnections = localStorage.getItem(savedConnectionsKey);
    const { locale, dictionary } = useI18nStore.getState();
    localStorage.removeItem(savedConnectionsKey);
    useI18nStore.setState({ locale: mobileInstancesSurfaceLocale, dictionary: dict });
    setReady(true);
    return () => {
      if (previousConnections === null) localStorage.removeItem(savedConnectionsKey);
      else localStorage.setItem(savedConnectionsKey, previousConnections);
      useI18nStore.setState({ locale, dictionary });
    };
  }, []);

  const state = new URLSearchParams(location.search).get("state");
  const states = state ? mobileInstancesSurfaceStates.filter(({ id }) => id === state) : mobileInstancesSurfaceStates;
  if (!ready) return null;

  return (
    <I18nProvider>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {states.map(({ id, width, direction }) => (
          <div key={id} dir={direction} data-testid={id} style={{ width, height: mobileInstancesSurfaceHeight }}>
            <MobileInstancesSurface onConnect={noop} onActiveConnectionDeleted={noop} />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
