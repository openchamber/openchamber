import { cleanup, host, signal, Text, View } from "nsh";

import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { showLocale } from "../../src/lib/i18n";
import { BackgroundShellsStrip } from "../../src/ui/background-shells-strip";
import type { BackgroundShellsStripProps } from "../../src/ui/background-shells-strip";
import { backgroundShellsStripStates, CHILD_SESSION_DIRECTORY, FIXTURE_CLOCK_AHEAD_MS } from "../../src/ui/background-shells-strip.states";
import type { BackgroundShellsStripState } from "../../src/ui/background-shells-strip.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function FixtureCase(props: { state: BackgroundShellsStripState }) {
  const { state } = props;
  const now = Date.now();
  const liveClock = host.params.liveClock === "true";
  const start = now + (liveClock ? 0 : FIXTURE_CLOCK_AHEAD_MS);
  const shells = signal(state.shells
    .filter((shell) => shell.background && shell.sessionID !== state.unrelatedSessionId)
    .map((shell) => ({ ...shell, startedAt: start + shell.startedAt })));
  const images = state.images.map((job) => ({ ...job, startedAt: start + job.startedAt }));
  const foregroundStoppingIds = signal<ReadonlySet<string>>(new Set(state.foregroundStoppingIds));
  const stopBackgroundShells: NonNullable<BackgroundShellsStripProps["stopBackgroundShells"]> = async (request) => {
    probe(`stop:${request.sessionID}:${request.sessionDirectory}:${request.shells.map((shell) => shell.command).join("|")}`)();
    for (const shell of request.shells) probe(`shell:${shell.shellID}:${shell.shellDirectory}`)();
    if (state.stopResult === "fail" && request.sessionID === state.childSessionId) throw new Error("offline");
    if (state.stopResult === "end") {
      const ended = new Set(request.shells.map((shell) => shell.shellID));
      shells.set(shells().filter((shell) => !ended.has(shell.id)));
    }
  };
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <BackgroundShellsStrip
        testID={state.id}
        sessionId={state.sessionId}
        directory={state.directory}
        defaultExpanded={state.defaultExpanded}
        shells={shells()}
        images={images}
        foregroundStoppingIds={foregroundStoppingIds()}
        stopBackgroundShells={stopBackgroundShells}
        now={liveClock ? undefined : now}
      />
      <If when={host.params.releaseForeground === "true" && state.foregroundStoppingIds.length > 0}>
        <View
          testID={`${state.id}-release`}
          role="button"
          onPress={() => foregroundStoppingIds.set(new Set([...foregroundStoppingIds()].slice(1)))}
        >
          <Text>Release foreground stop</Text>
        </View>
      </If>
    </View>
  );
}

export function BackgroundShellsStripFixture() {
  const ready = signal(host.params.language === "en");
  if (!ready()) void showLocale("fr").then(() => ready.set(true));
  const states = backgroundShellsStripStates.filter((state) => !host.params.only || state.id === host.params.only);
  const previous = useGlobalSessionsStore.getState().entityById;
  const sessions = new Map(previous);
  for (const state of states) {
    const child: Session = {
      id: state.childSessionId, parentID: state.id, directory: CHILD_SESSION_DIRECTORY,
      title: state.childSessionId, projectID: "project", cost: 0,
      time: { created: 1, updated: 1 },
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    };
    sessions.set(child.id, child);
  }
  useGlobalSessionsStore.setState({ entityById: sessions });
  cleanup(() => useGlobalSessionsStore.setState({ entityById: previous }));
  const columns = states.length > 7 ? [states.slice(0, 7), states.slice(7)] : [states];
  return (
    <If when={ready()}>
      <View testID="fixture" class="self-start flex-row items-start gap-8 bg-background px-12 pt-16 pb-4 text-foreground antialiased">
        {columns.map((column) => (
          <View class="items-start gap-2">
            {column.map((state) => <FixtureCase state={state} />)}
          </View>
        ))}
      </View>
      <If when={host.params.testToasts === "true"}><Toaster /></If>
    </If>
  );
}
