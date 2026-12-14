import "./zone-drop-overlay-context";

import * as React from "react";

import { ZoneDropOverlay } from "@/components/layout/ZoneDropOverlay";
import { useZoneDragStore } from "@/components/layout/zoneDrag";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { CONTEXT_ZONES } from "@/lib/workspace/zones";

import { zoneDropOverlayState, zoneDropProbe } from "../../../src/ui/zone-drop-overlay.states";

const state = zoneDropOverlayState(new URLSearchParams(location.search).get("unit") ?? undefined);

function tagOverlay() {
  const drag = state.drag;
  const overlay = document.querySelector('body > div[aria-hidden="true"].fixed');
  const fixture = document.getElementById("fixture");
  if (!drag || !overlay || !fixture) return;
  overlay.setAttribute("data-testid", state.id);
  const [scrim, ...rest] = Array.from(overlay.children);
  scrim?.setAttribute("data-testid", `${state.id}-scrim`);
  const plates = state.inContextWindow ? CONTEXT_ZONES.filter((zone) => drag.targets[zone].width > 0 && drag.targets[zone].height > 0) : [];
  const zones = CONTEXT_ZONES.filter((zone) => drag.frames[zone].width > 0 && drag.frames[zone].height > 0);
  plates.forEach((zone, index) => rest[index]?.setAttribute("data-testid", `${state.id}-${zone}-plate`));
  zones.forEach((zone, index) => rest[plates.length + index]?.setAttribute("data-testid", `${state.id}-${zone}`));
  rest.at(-1)?.setAttribute("data-testid", `${state.id}-chip`);
  fixture.append(overlay);
  return overlay;
}

function Frame() {
  const { locale, t } = useI18n();
  const [pressed, setPressed] = React.useState(false);
  const ready = locale === state.locale;

  React.useLayoutEffect(() => {
    if (state.locale !== "en") void useI18nStore.getState().setLocale(state.locale);
  }, []);

  React.useLayoutEffect(() => {
    if (!ready) return;
    const drag = state.drag && state.labelKey ? { ...state.drag, label: t(state.labelKey) } : state.drag;
    useZoneDragStore.setState({ drag, hovered: state.hovered });
    let portal = tagOverlay();
    const observer = new MutationObserver(() => { portal = tagOverlay() ?? portal; });
    observer.observe(document.body, { childList: true });
    return () => {
      observer.disconnect();
      if (portal?.isConnected) document.body.append(portal);
      useZoneDragStore.setState({ drag: null, hovered: null });
    };
  }, [ready, t]);

  return (
    <div data-testid={ready ? `${state.id}-frame` : undefined} className="relative" style={state.frame}>
      {ready && state.passThrough && (
        <button
          type="button"
          data-testid={`${state.id}-behind`}
          aria-label={t(zoneDropProbe.labelKey)}
          className="absolute outline-none focus-visible:bg-primary"
          style={zoneDropProbe.style}
          onClick={() => setPressed(true)}
        />
      )}
      {pressed && <div data-testid={`${state.id}-pressed`} className="absolute bg-primary" style={zoneDropProbe.markerStyle} />}
      {ready && <ZoneDropOverlay />}
    </div>
  );
}

export function ZoneDropOverlayFixture() {
  return <I18nProvider><Frame /></I18nProvider>;
}
