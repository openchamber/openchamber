import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { PauseClock } from "../../src/ui/pause-clock";
import { SubagentStatusRow } from "../../src/ui/subagent-status-row";
import {
  SUBAGENT_FIXTURE_DIRECTORY,
  SUBAGENT_FIXTURE_LOCALE,
  SUBAGENT_FIXTURE_READ_DIRECTORY,
  subagentFixtureLive,
  subagentStatusRowStates,
  type SubagentStatusRowFixtureState,
} from "../../src/ui/subagent-status-row.states";
import { probe } from "../probe";

function FixtureRow({ state, now }: { state: SubagentStatusRowFixtureState; now: number }) {
  const { row, id } = state;
  const live = subagentFixtureLive(state, now);
  const expanded = signal(state.expanded);
  const onClick = probe(`${id}:open:${row.child.id}`);
  return (
    <View testID={`${id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <SubagentStatusRow
        testID={id}
        row={row}
        directory={SUBAGENT_FIXTURE_DIRECTORY}
        ariaLabel={t("chat.workStatus.action.openSubagent", { name: row.child.title.trim() || t("chat.workStatus.subagent.untitled") })}
        expanded={expanded()}
        onClick={state.clickable ? () => {
          onClick();
          if (expanded() !== undefined) expanded.set(!expanded());
        } : undefined}
        showActivity={state.showActivity}
        subagentRowLook={state.id.endsWith("-resting") ? undefined : state.look}
        subagentElapsedMs={row.child.time.idle === row.child.time.created ? undefined : (row.child.time.idle ?? row.child.time.updated) - row.child.time.created}
        activityStartedAt={live.startedAt}
        sessionReadDirectory={row.child.directory === SUBAGENT_FIXTURE_DIRECTORY ? undefined : SUBAGENT_FIXTURE_READ_DIRECTORY}
        formattedTelemetryTokens={state.tokensText}
        activity={live.activity}
        context={state.contextTokens ? {
          messages: live.messages,
          usageTone: state.id.endsWith("-asked") ? "critical" : state.id.endsWith("-blocked") ? "warn" : "safe",
        } : undefined}
      />
    </View>
  );
}

export function SubagentStatusRowFixture() {
  const now = signal<number | null>(null);
  const requestedLocale = host.params.locale === "en" ? "en" : SUBAGENT_FIXTURE_LOCALE;
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(requestedLocale).then((loaded) => {
    if (loaded) now.set(Date.now());
  });
  return () => {
    const seededAt = now();
    return seededAt === null ? null : (
      <PauseClock paused={host.params.liveClock !== "true"}>
        <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground">
          {subagentStatusRowStates.map((state) => <FixtureRow state={state} now={seededAt} />)}
        </View>
      </PauseClock>
    );
  };
}
