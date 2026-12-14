import { useContext, useState } from "react";

import { ZonePane } from "@/components/layout/ZonePane";
import { guestPaneVisibility } from "@/components/layout/guestPaneVisibility";
import { setZoneBody } from "@/components/layout/zoneHosts";
import { ZoneClosingContext, ZoneInteractiveContext } from "@/components/layout/zoneInteractiveContext";
import { PauseClock } from "@/components/ui/pause-clock";
import { ClockPausedContext } from "@/hooks/clockPausedContext";
import { DockedPanelSurfaceContext } from "@/hooks/usePageColors";
import { I18nProvider, useI18n } from "@/lib/i18n";

import {
  ZONE_PANE_CONTROL_CLASS, ZONE_PANE_RTL_TITLE, ZONE_PANE_TEXT_CLASS, zonePaneFrames, zonePaneStates,
} from "../../../src/ui/zone-pane.states";
import { Tagger } from "./tag";

type State = (typeof zonePaneStates)[number];
type Zone = State["props"]["zone"];

const hosts = {
  left: (node: HTMLDivElement | null) => setZoneBody("left", node),
  right: (node: HTMLDivElement | null) => setZoneBody("right", node),
  bottom: (node: HTMLDivElement | null) => setZoneBody("bottom", node),
} satisfies Record<Zone, (node: HTMLDivElement | null) => void>;

function tagPanes(root: HTMLElement) {
  for (const { id } of zonePaneStates) {
    root.querySelector(`[data-zone-pane-content="${id}"]`)?.parentElement?.setAttribute("data-testid", id);
  }
}

function PaneContent({ state }: { state: State }) {
  const { t } = useI18n();
  const docked = useContext(DockedPanelSurfaceContext);
  const interactive = useContext(ZoneInteractiveContext);
  const closing = useContext(ZoneClosingContext);
  const paused = useContext(ClockPausedContext);
  if (state.content === "empty") return null;
  if (state.content === "guest") return <GuestAction id={state.id} />;
  const label = state.content === "description" ? t("contextPanel.editorEmpty.description")
    : state.content === "rtl" ? ZONE_PANE_RTL_TITLE : t("contextPanel.editorEmpty.title");
  return (
    <>
      {state.props.className && state.content !== "description" ? (
        <span
          data-testid={`${state.id}-${docked ? "docked" : "floating"}-${interactive ? "interactive" : "noninteractive"}-${closing ? "closing" : "settled"}-${paused ? "paused" : "running"}`}
          className="size-2 shrink-0 bg-primary"
        />
      ) : null}
      <span data-testid={`${state.id}-label`} className={`${ZONE_PANE_TEXT_CLASS} block${state.content === "rtl" ? " min-w-0 flex-1" : ""}`}>{label}</span>
    </>
  );
}

function GuestAction({ id }: { id: string }) {
  const { t } = useI18n();
  const [activated, setActivated] = useState(false);
  return (
    <button
      type="button"
      data-testid={`${id}-action`}
      className={ZONE_PANE_CONTROL_CLASS}
      onClick={() => setActivated(true)}
    >
      <span className={ZONE_PANE_TEXT_CLASS}>{t("walkthrough.action.refresh")}</span>
      {activated ? <span data-testid={`${id}-activated`} className="absolute end-1 top-1 size-1 bg-primary" /> : null}
    </button>
  );
}

function Frame({ zone, revealed }: { zone: Zone; revealed: boolean }) {
  return zonePaneStates.filter((state) => state.props.zone === zone).map((state) => {
    const shown = state.startShown !== revealed;
    const visibility = state.content === "guest" ? guestPaneVisibility(shown) : undefined;
    return (
      <PauseClock key={state.id} paused={state.parentPaused === true}>
        <ZonePane
          {...state.props}
          className={visibility?.className ? `${state.props.className} ${visibility.className}` : state.props.className}
          inert={visibility?.inert ?? state.props.inert}
        >
          <div data-zone-pane-content={state.id} className="contents">
            <PaneContent state={state} />
            {state.startShown === false && revealed ? <span data-testid="zone-pane-guest-revealed" className="size-2 bg-primary" /> : null}
          </div>
        </ZonePane>
      </PauseClock>
    );
  });
}

function PaneFixtures() {
  const { t } = useI18n();
  const [revealed, setRevealed] = useState(false);
  return (
    <div className="flex w-max flex-col items-start gap-3 bg-background p-4 text-foreground">
      <Tagger apply={tagPanes} />
      <button
        type="button"
        data-testid="zone-pane-toggle"
        className={ZONE_PANE_CONTROL_CLASS}
        onClick={() => setRevealed(!revealed)}
      >
        <span className={ZONE_PANE_TEXT_CLASS}>{t(revealed ? "dialog.common.actions.close" : "chat.autoReview.actions.open")}</span>
      </button>
      <div className="flex items-start gap-3">
        {zonePaneFrames.map(({ zone, width, direction }) => (
          <div
            key={zone}
            ref={hosts[zone]}
            dir={direction}
            data-testid={`zone-pane-${zone}-frame`}
            className={zone === "right" ? "relative flex h-[88px] flex-col gap-2" : "flex flex-col gap-2"}
            style={{ width }}
          >
            <Frame zone={zone} revealed={revealed} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ZonePaneFixture() {
  return <I18nProvider><PaneFixtures /></I18nProvider>;
}
