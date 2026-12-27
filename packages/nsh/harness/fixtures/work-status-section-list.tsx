import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { WorkStatusSectionList, type WorkStatusSectionListProps } from "../../src/ui/work-status-section-list";
import { statusView, workStatusSectionListStates, type WorkStatusSectionListState } from "../../src/ui/work-status-section-list.states";
import { probe } from "../probe";

type Action = { ok: true } | { ok: false; message: string | null };

function Frame({ state }: { state: WorkStatusSectionListState }) {
  const { id, width, direction, gitStatus, ...props } = state;
  const session = signal(state.sessionId);
  const visible = signal(state.visible);
  const git = signal(gitStatus);
  const nextReady = signal(false);
  let finish: ((result: Action) => void) | undefined;
  const interactive = host.params.scenario === "source-lifecycle" && state.id === "work-status-section-list-monitor";
  const sections: WorkStatusSectionListProps["sections"] = {
    primary: { get gitStatus() { return git(); } },
    extension: (guest, sessionId) => ({
      guestView: {
        view: sessionId === "ses_b" && !nextReady() ? null : statusView(guest.id, sessionId ?? "draft"),
        refresh: async () => probe(`${id}:refresh:${sessionId}`)(),
        postAction: async (event: { id: string }) => {
          probe(`${id}:action:${sessionId}:${event.id}`)();
          return interactive ? new Promise<Action>((resolve) => { finish = resolve; }) : { ok: true };
        },
      },
    }),
  };
  return (
    <View testID={id} style={{ width, direction }}>
      {interactive ? (
        <View class="flex-row gap-2">
          <Button testID={`${id}-hide`} label="Hide" onPress={() => visible.set(false)} />
              <Button testID={`${id}-switch`} label="Switch" onPress={() => { session.set("ses_b"); visible.set(true); }} />
          <Button testID={`${id}-finish`} label="Finish" onPress={() => finish?.({ ok: true })} />
          <Button testID={`${id}-load`} label="Load" onPress={() => nextReady.set(true)} />
        </View>
      ) : null}
      {host.params.scenario === "first-leaves" ? <View testID={`${id}-leave`} class="h-6" onMouseEnter={() => git.set(undefined)} /> : null}
      <WorkStatusSectionList
        {...props}
        sessionId={session()}
        visible={visible()}
        testID={id}
        observeSessionRecord={(sessionId) => {
          probe(`${id}:demand:${sessionId}`)();
          return probe(`${id}:release:${sessionId}`);
        }}
        sections={sections}
      />
    </View>
  );
}

export function WorkStatusSectionListFixture() {
  const translated = host.params.locale === "ar";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  const only = host.params.scenario === "source-lifecycle" ? "work-status-section-list-monitor"
    : host.params.scenario === "first-leaves" ? "work-status-section-list-repository" : null;
  const states = only ? workStatusSectionListStates.filter((state) => state.id === only) : workStatusSectionListStates;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? states.map((state) => <Frame state={state} />) : null}
    </View>
  );
}
