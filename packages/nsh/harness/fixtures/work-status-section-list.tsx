import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { WorkStatusSectionList } from "../../src/ui/work-status-section-list";
import { statusView, workStatusSectionListStates, type WorkStatusSectionListState } from "../../src/ui/work-status-section-list.states";
import { probe } from "../probe";

type Action = { ok: true } | { ok: false; message: string | null };

function Frame({ state }: { state: WorkStatusSectionListState }) {
  const { id, width, direction, gitStatus, ...props } = state;
  const session = signal(state.sessionId);
  const visible = signal(state.visible);
  const nextReady = signal(false);
  let finish: ((result: Action) => void) | undefined;
  const interactive = host.params.scenario === "source-lifecycle" && state.id === "work-status-section-list-monitor";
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
      <WorkStatusSectionList
        {...props}
        sessionId={session()}
        visible={visible()}
        testID={id}
        observeSessionRecord={(sessionId) => {
          probe(`${id}:demand:${sessionId}`)();
          return probe(`${id}:release:${sessionId}`);
        }}
        sections={{
          primary: { gitStatus },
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
        }}
      />
    </View>
  );
}

export function WorkStatusSectionListFixture() {
  const translated = host.params.locale === "ar";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  const states = host.params.scenario === "source-lifecycle"
    ? workStatusSectionListStates.filter((state) => state.id === "work-status-section-list-monitor")
    : workStatusSectionListStates;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? states.map((state) => <Frame state={state} />) : null}
    </View>
  );
}
