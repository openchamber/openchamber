import { useState } from "react";
import type { CSSProperties } from "react";

import { MovablePane } from "@/components/layout/MovablePane";
import { setZoneBody } from "@/components/layout/zoneHosts";
import { I18nProvider, useI18n } from "@/lib/i18n";
import type { ContextZone } from "@/lib/workspace/zones";

import {
  fixtureHeight, fixtureWidth, frameHeight, frameInset, frameTop, movablePaneStates,
  nextZone, paneHeight, paneZones, rtlFileName, zonePlacement,
} from "../../../src/ui/movable-pane.states";
import type { MovablePaneState } from "../../../src/ui/movable-pane.states";

const registerBody = {
  left: (node: HTMLDivElement | null) => setZoneBody("left", node),
  right: (node: HTMLDivElement | null) => setZoneBody("right", node),
  bottom: (node: HTMLDivElement | null) => setZoneBody("bottom", node),
};

function BodyHost({ zone }: { zone: ContextZone }) {
  const { column, span, top } = zonePlacement(zone);
  const style: CSSProperties & Record<`--fixture-pane-${string}`, number> = {
    display: "contents",
    "--fixture-pane-column": column,
    "--fixture-pane-span": span,
    "--fixture-pane-top": top,
  };
  return <div ref={registerBody[zone]} style={style} />;
}

function PaneFixture({ state, index, waitForLeft }: { state: MovablePaneState; index: number; waitForLeft: boolean }) {
  const { t } = useI18n();
  const [zone, setZone] = useState<ContextZone>(state.content === "draft" && waitForLeft ? "left" : state.zone);
  const [mounted, setMounted] = useState(true);
  const live = state.content === "draft";
  const start = state.direction === "rtl"
    ? "1 - var(--fixture-pane-column) - var(--fixture-pane-span)"
    : "var(--fixture-pane-column)";
  const text = state.content === "title"
    ? t("layout.mainTab.chat")
    : state.content === "instructions" ? t("chat.chatInput.placeholder.chat") : rtlFileName;
  return (
    <>
      {live && (
        <button
          type="button"
          data-testid="movable-pane-close"
          disabled={!mounted}
          onClick={() => setMounted(false)}
          className="absolute left-[168px] top-4 flex h-8 w-32 items-center justify-center rounded bg-muted/30 hover:bg-muted/50 active:bg-muted/70 disabled:opacity-50"
        >
          {t("contextPanel.actions.closePanel")}
        </button>
      )}
      {mounted && (
        <MovablePane zone={zone}>
          {state.content === "empty" ? null : (
            <div
              data-testid={state.id}
              dir={state.direction}
              className="absolute flex flex-col justify-center bg-muted/30 ps-2 pe-2"
              style={{
                left: `calc(${frameInset}px + (${start}) * ${state.width}px)`,
                top: `calc(${frameTop(index)}px + var(--fixture-pane-top) * 1px)`,
                width: `calc(var(--fixture-pane-span) * ${state.width}px)`,
                height: paneHeight,
              }}
            >
              {live ? (
                <input
                  data-testid={`${state.id}-draft`}
                  aria-label={t("layout.mainTab.chat")}
                  defaultValue=""
                  className="h-6 border-0 bg-transparent p-0 text-sm leading-5 text-foreground"
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    setZone(nextZone);
                  }}
                />
              ) : <span className="text-start">{text}</span>}
            </div>
          )}
        </MovablePane>
      )}
    </>
  );
}

function Gallery({ waitForLeft }: { waitForLeft: boolean }) {
  const { t } = useI18n();
  const [leftAvailable, setLeftAvailable] = useState(!waitForLeft);
  return (
    <div className="relative bg-background text-sm leading-5 text-foreground antialiased" style={{ width: fixtureWidth, height: fixtureHeight }}>
      {movablePaneStates.map((state, index) => (
        <div
          key={state.id}
          data-testid={`${state.id}-frame`}
          dir={state.direction}
          className="absolute bg-muted/30"
          style={{ left: frameInset, top: frameTop(index), width: state.width, height: frameHeight }}
        />
      ))}
      {paneZones.map((zone) => zone !== "left" || leftAvailable ? <BodyHost key={zone} zone={zone} /> : null)}
      {movablePaneStates.map((state, index) => <PaneFixture key={state.id} state={state} index={index} waitForLeft={waitForLeft} />)}
      <button
        type="button"
        data-testid="movable-pane-toggle-host"
        onClick={() => setLeftAvailable((available) => !available)}
        className="absolute left-4 top-4 flex h-8 w-36 items-center justify-center rounded bg-muted/30 hover:bg-muted/50 active:bg-muted/70"
      >
        {t(leftAvailable ? "contextPanel.actions.collapsePanel" : "contextPanel.actions.expandPanel")}
      </button>
    </div>
  );
}

export function MovablePaneFixture() {
  const waitForLeft = new URLSearchParams(location.search).get("state") === "movable-pane-initially-missing";
  return <I18nProvider><Gallery waitForLeft={waitForLeft} /></I18nProvider>;
}
