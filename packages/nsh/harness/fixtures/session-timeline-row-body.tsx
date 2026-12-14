import { Image, Text, View } from "nsh";
import type { JSX } from "nsh";

import { t } from "../../src/lib/i18n";
import { icons } from "../../src/ui/icons";
import { RowPlaceSlot, SessionTimelineRowBody, TimelineProjectIcon, TimelineProjectName } from "../../src/ui/session-timeline-row-body";
import {
  rowPlaceSlotStates,
  sessionTimelineRowBodyStates,
  timelineProjectIconStates,
  timelineProjectNameStates,
} from "../../src/ui/session-timeline-row-body.states";
import type { FixturePlace, SessionTimelineRowBodyState } from "../../src/ui/session-timeline-row-body.states";

const chip = (id: string, slot: string, text: string | undefined): JSX.Element =>
  text ? <Text testID={`${id}-${slot}`} class="text-[12px] leading-[17px] text-muted-foreground">{text}</Text> : null;

const dot = (id: string, slot: string, on: boolean | undefined, fill: string): JSX.Element =>
  on ? <View testID={`${id}-${slot}`} class={`size-1.5 rounded-full ${fill}`} /> : null;

const placeMark = (place: FixturePlace | undefined) => (place ? { place: place.place, label: t(place.labelKey) } : null);

function Row(props: { state: SessionTimelineRowBodyState }) {
  const s = props.state;
  return (
    <SessionTimelineRowBody
      testID={s.id}
      compact={s.compact}
      project={s.project?.project ?? null}
      projectLabel={s.projectLabel ?? null}
      projectIconName={s.project?.iconName}
      projectIconColor={s.project?.iconColor}
      projectDirectoryName={s.project?.directoryName}
      projectNamesShown
      title={s.title}
      titleClassName={s.titleClassName ?? ""}
      titleMark={dot(s.id, "title-mark", s.titleMark, "bg-primary")}
      branchLabel={s.branchLabel ?? null}
      placeMark={placeMark(s.place)}
      metaLineLead={chip(s.id, "meta-lead", s.metaLineLead)}
      leadToggle={s.leadToggle ? (
        <Image
          testID={`${s.id}-toggle`}
          src={icons["arrow-right-s"]}
          class="tint-current size-3 shrink-0 text-muted-foreground"
        />
      ) : null}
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

export function SessionTimelineRowBodyFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {sessionTimelineRowBodyStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-row" style={{ width: state.width, direction: state.direction }}>
          <Row state={state} />
        </View>
      ))}
      {timelineProjectIconStates.map(({ id, direction, project, label }) => (
        <View testID={`${id}-frame`} class="flex-row items-center" style={{ direction }}>
          <TimelineProjectIcon
            testID={id}
            project={project.project}
            label={label}
            iconName={project.iconName}
            iconColor={project.iconColor}
          />
        </View>
      ))}
      {timelineProjectNameStates.map(({ id, width, direction, project, fallback, separated }) => (
        <View testID={`${id}-frame`} class="flex-row items-center gap-1" style={{ width, direction }}>
          <TimelineProjectName
            testID={id}
            project={project.project}
            fallback={fallback}
            separated={separated}
            directoryName={project.directoryName}
          />
        </View>
      ))}
      {rowPlaceSlotStates.map(({ id, direction, place }) => (
        <View testID={`${id}-frame`} class="flex-row items-center" style={{ direction }}>
          <RowPlaceSlot testID={id} mark={{ place: place.place, label: t(place.labelKey) }} />
        </View>
      ))}
    </View>
  );
}
