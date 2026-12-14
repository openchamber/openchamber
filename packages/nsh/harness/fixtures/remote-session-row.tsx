import { host, platform, signal, Text, View } from "nsh";
import type { Signal } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { RemoteSessionRow } from "../../src/ui/remote-session-row";
import { remoteSessionRowCached, remoteSessionRowStates } from "../../src/ui/remote-session-row.states";
import type { RemoteSessionRowState } from "../../src/ui/remote-session-row.states";
import { probe } from "../probe";

function Row({ state, selectedId }: { state: RemoteSessionRowState; selectedId: Signal<string | undefined> }) {
  const opened = probe(`${state.id}:onOpened`);
  const disconnected = signal(false);
  const machine = () => disconnected() && state.machine ? { ...state.machine, reach: "unreachable" as const } : state.machine;
  const cached = remoteSessionRowCached(state);
  let firstAttempt = true;
  return (
    <RemoteSessionRow
      testID={state.id}
      row={{ key: state.remote.id, kind: "remote-session", remote: state.remote, depth: state.depth, mixed: state.mixed, estimateSize: 32 }}
      machine={machine()}
      cached={cached}
      selected={selectedId() === state.id}
      openSessionOnMachine={async (sessionId, machineId) => {
        probe(`${state.id}:open:${sessionId}:${machineId}`)();
        if (host.params.deferOpen === state.id) {
          if (firstAttempt) {
            firstAttempt = false;
            return false;
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 1000));
        }
        selectedId.set(state.id);
        return true;
      }}
      onOpened={() => {
        opened();
        if (state.disconnectOnOpen) disconnected.set(true);
      }}
      renderRow={
        state.renderRow
          ? (row) => {
            if (row.kind !== "session") throw new Error("Expected a converted session row");
            const { node, ...fields } = row;
            probe(`${state.id}:render:${JSON.stringify({ ...fields, node })}`)();
            return (
              <View testID={`${state.id}-session`} class="py-[5px]">
                <Text class="text-[13.5px] leading-[20px]">{node.session.title}</Text>
              </View>
            );
          }
          : undefined
      }
    />
  );
}

export function RemoteSessionRowFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (host.params.lang === "uk") void showLocale("uk");
  const selectedId = signal(remoteSessionRowStates.find((state) => state.selected)?.id);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {remoteSessionRowStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <Row state={state} selectedId={selectedId} />
        </View>
      ))}
    </View>
  );
}
