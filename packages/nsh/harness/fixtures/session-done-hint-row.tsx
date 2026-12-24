import { host, platform, signal, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { SessionDoneHintRow } from "../../src/ui/session-done-hint-row";
import { DONE_HINT_LOCALE, doneHintFixtureSettings, doneHintFixtureStates } from "../../src/ui/session-done-hint-row.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

const touch = platform.idiom === "phone" || platform.idiom === "pad";

function DoneHintFrame({ state }: { state: ReturnType<typeof doneHintFixtureStates>[number] }) {
  const { id, width, direction, props } = state;
  const session = signal(props.session);
  const directory = signal(props.directory);
  const status = signal(props.status);
  const settle = probe(`settle:${id}`);
  const write = probe(`write:${id}`);
  const leave = probe(`leave:${id}`);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <SessionDoneHintRow
        {...props}
        directory={directory()}
        session={session()}
        status={status()}
        testID={id}
        settleRunningOperatorChildren={(ids) => {
          for (const id of ids) probe(`confirm:${id}`)();
          settle();
          if (host.params.result === "changed-folder") {
            directory.set("/other-folder");
            return Promise.resolve(true);
          }
          if (host.params.result === "woken") {
            status.set({ type: "busy" });
            return Promise.resolve(true);
          }
          return host.params.result === "cancel" ? Promise.resolve(false) : true;
        }}
        setSessionWorkState={async (sessionId, directory, state) => {
          write();
          if (sessionId !== props.sessionId || directory !== props.directory || state !== "done") {
            throw new Error("Unexpected session work update");
          }
          if (host.params.result === "error") throw new Error("Work update failed");
          if (host.params.result === "stale") return null;
          if (host.params.result === "hold") return new Promise(() => {});
          return session() ?? null;
        }}
        leaveFinishedSessions={(ids) => {
          if (ids.length !== 1 || ids[0] !== props.sessionId) throw new Error("Unexpected session to close");
          leave();
          session.set(null);
        }}
      />
    </View>
  );
}

export function SessionDoneHintRowFixture() {
  const states = doneHintFixtureStates(String(host.params.state ?? ""));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  useUIStore.setState(doneHintFixtureSettings(states));
  void showLocale(DONE_HINT_LOCALE);
  return (
    <View testID="fixture" class={`self-start items-start gap-3 bg-background pb-4 pt-12 text-foreground ${touch ? "px-4" : "px-[112px]"}`}>
      {states.map((state) => <DoneHintFrame state={state} />)}
      <Toaster rtl />
    </View>
  );
}
