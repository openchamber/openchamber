import * as React from "react";
import type { ReactNode } from "react";

import { Icon } from "@/components/icon/Icon";
import { RowPlaceSlot, SessionTimelineRowBody, TimelineProjectIcon, TimelineProjectName } from "@/components/session/sidebar/sessions/SessionTimelineRowBody";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useProjectsStore } from "@/stores/useProjectsStore";

import {
  rowPlaceSlotStates,
  sessionTimelineRowBodyStates,
  timelineProjectIconStates,
  timelineProjectNameStates,
} from "../../../src/ui/session-timeline-row-body.states";
import type { FixturePlace, SessionTimelineRowBodyState } from "../../../src/ui/session-timeline-row-body.states";
import { Tag, Tagger } from "./tag";

useProjectsStore.setState({
  projects: [
    { id: "project-a", path: "/work/akm" },
    { id: "project-b", path: "/work/openchamber-website" },
  ],
});

const chip = (id: string, slot: string, text: string | undefined): ReactNode =>
  text ? <span data-testid={`${id}-${slot}`} className="typography-micro text-muted-foreground">{text}</span> : null;

const dot = (id: string, slot: string, on: boolean | undefined, fill: string): ReactNode =>
  on ? <span data-testid={`${id}-${slot}`} className={`block size-1.5 rounded-full ${fill}`} /> : null;

function tagLines(root: HTMLElement) {
  for (const { id, compact } of sessionTimelineRowBodyStates) {
    if (compact) continue;
    const body = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild?.firstElementChild;
    body?.children[0]?.setAttribute("data-testid", `${id}-first-line`);
    body?.children[1]?.setAttribute("data-testid", `${id}-second-line`);
  }
}

function TooltipsInFixture() {
  React.useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const adopt = () => {
      const trigger = fixture.querySelector("[data-popup-open][data-testid]");
      for (const content of document.querySelectorAll('[data-slot="tooltip-content"]')) {
        const id = trigger?.getAttribute("data-testid");
        if (id && !content.hasAttribute("data-testid")) content.setAttribute("data-testid", `${id}-tooltip`);
        let top: Element | null = content;
        while (top?.parentElement && top.parentElement !== document.body) top = top.parentElement;
        if (top && top.parentElement === document.body && top !== fixture) fixture.append(top);
      }
    };
    adopt();
    const observer = new MutationObserver(adopt);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open"] });
    return () => observer.disconnect();
  }, []);
  return null;
}

function Row({ state: s }: { state: SessionTimelineRowBodyState }) {
  const { t } = useI18n();
  const placeMark = (place: FixturePlace | undefined) => (place ? { place: place.place, label: t(place.labelKey) } : null);
  return (
    <SessionTimelineRowBody
      compact={s.compact}
      project={s.project?.project ?? null}
      projectLabel={s.projectLabel ?? null}
      title={s.title}
      titleClassName={s.titleClassName ?? ""}
      titleMark={dot(s.id, "title-mark", s.titleMark, "bg-primary")}
      branchLabel={s.branchLabel ?? null}
      placeMark={placeMark(s.place)}
      metaLineLead={chip(s.id, "meta-lead", s.metaLineLead)}
      leadToggle={s.leadToggle ? <Icon name="arrow-right-s" className="size-3 flex-shrink-0 text-muted-foreground" data-testid={`${s.id}-toggle`} /> : null}
      statusDot={dot(s.id, "status", s.statusDot, "bg-primary")}
      pinnedMarker={dot(s.id, "pinned", s.pinned, "bg-muted-foreground")}
      timeSlot={s.timeSlot ?? null}
      directoryIndicator={null}
      prBadge={chip(s.id, "pr", s.prBadge)}
      zombieIndicator={s.zombie ? chip(s.id, "zombie", s.zombie) : null}
      goal={chip(s.id, "goal", s.goal)}
      marks={chip(s.id, "marks", s.marks)}
      badges={chip(s.id, "badges", s.badges)}
      endBadges={chip(s.id, "end-badges", s.endBadges)}
      doneHint={chip(s.id, "done", s.doneHint)}
      metaPaddingClass={s.metaPaddingClass}
      hideMetaOnHoverClass=""
    />
  );
}

function PlaceSlot({ id, place }: { id: string; place: FixturePlace }) {
  const { t } = useI18n();
  return (
    <Tag id={id}>
      <RowPlaceSlot mark={{ place: place.place, label: t(place.labelKey) }} />
    </Tag>
  );
}

export function SessionTimelineRowBodyFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagLines} />
        <TooltipsInFixture />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {sessionTimelineRowBodyStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ display: "flex", width: state.width }}>
              <Tag id={state.id}>
                <Row state={state} />
              </Tag>
            </div>
          ))}
          {timelineProjectIconStates.map(({ id, direction, project, label }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", alignItems: "center" }}>
              <Tag id={id}>
                <TimelineProjectIcon project={project.project} label={label} />
              </Tag>
            </div>
          ))}
          {timelineProjectNameStates.map(({ id, width, direction, project, fallback, separated }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", alignItems: "center", gap: 4, width }}>
              <Tag id={id}>
                <TimelineProjectName project={project.project} fallback={fallback} separated={separated} />
              </Tag>
            </div>
          ))}
          {rowPlaceSlotStates.map(({ id, direction, place }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ display: "flex", alignItems: "center" }}>
              <PlaceSlot id={id} place={place} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
