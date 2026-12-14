import { host, platform, signal, View } from "nsh";

import { dateToLocaleDateString } from "../../src/lib/i18n/intl";
import { SessionSidebarActivityHeader, SessionSidebarCaption, SessionSidebarDateHeading } from "../../src/ui/session-sidebar-header-presentation";
import { ADD_PROJECT_SHORTCUT, HEADER_UNIT, sessionSidebarHeaderPresentationStates } from "../../src/ui/session-sidebar-header-presentation.states";
import { probe } from "../probe";

type State = typeof sessionSidebarHeaderPresentationStates[number];

function HeaderState({ state }: { state: State }) {
  if (state.kind === "date") {
    const day = state.props.day;
    const formattedTimelineDate = state.locale && day
      ? dateToLocaleDateString(Date.parse(day.dayKey), "de-DE", { month: "short", day: "numeric", timeZone: "UTC" })
      : undefined;
    return <SessionSidebarDateHeading {...state.props} testID={state.id} formattedTimelineDate={formattedTimelineDate} />;
  }
  const collapsed = signal(state.props.collapsed);
  const toggle = probe(`toggle:${state.id}`);
  const onToggle = () => {
    toggle();
    collapsed.set(!collapsed());
  };
  const statusIndicator = state.status ? <View class="size-1.5 rounded-full bg-status-success" /> : undefined;
  const addProjectShortcut = state.unassigned ? "" : ADD_PROJECT_SHORTCUT;
  const requestDirectoryDialog = probe(`project:${state.id}`);
  if (state.kind === "activity") {
    return (
      <SessionSidebarActivityHeader
        {...state.props}
        testID={state.id}
        collapsed={collapsed()}
        statusIndicator={statusIndicator}
        onToggle={onToggle}
        onNewChat={probe(`chat:${state.id}`)}
        requestDirectoryDialog={requestDirectoryDialog}
        addProjectShortcut={addProjectShortcut}
      />
    );
  }
  return (
    <SessionSidebarCaption
      {...state.props}
      testID={state.id}
      collapsed={collapsed()}
      onToggle={onToggle}
      statusIndicator={statusIndicator}
      requestDirectoryDialog={requestDirectoryDialog}
      addProjectShortcut={addProjectShortcut}
    />
  );
}

export function SessionSidebarActivityHeaderFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const states = host.params.state
    ? sessionSidebarHeaderPresentationStates.filter((state) => state.id === `${HEADER_UNIT}-${host.params.state}`)
    : sessionSidebarHeaderPresentationStates;
  return (
    <View testID="fixture" class="self-start items-start gap-2.5 bg-background px-8 pb-4 pt-12 text-foreground antialiased">
      {states.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <HeaderState state={state} />
        </View>
      ))}
    </View>
  );
}
