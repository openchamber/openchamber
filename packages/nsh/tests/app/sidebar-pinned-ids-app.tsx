import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import type { Session } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getPinnedSessionKey, isSessionPinned } from "@/lib/sessionPins";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { setPendingPin } from "@/stores/useSessionPinnedStore";

import { sidebarPinnedIds } from "../../src/app/sidebar/pinned-ids";
import { Button } from "../../src/ui/button";

const DIRECTORY = "/work/one";
const session = (id: string, pinned: boolean): Session => ({
  id, projectID: "p1", directory: DIRECTORY, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
  metadata: pinned ? { openchamber: { pinned: { at: 1 } } } : {},
});
const key = getPinnedSessionKey(getRuntimeKey(), DIRECTORY, "listed") ?? "";
const native = signal<readonly Session[]>([session("listed", true), session("native-only", true)]);
const same = (left: ReadonlySet<string>, right: ReadonlySet<string>) => left.size === right.size && [...left].every((id) => right.has(id));

useGlobalSessionsStore.setState({ activeSessions: [session("listed", true)] });

function Pins() {
  const ids = sidebarPinnedIds(native, same);
  return (
    <View>
      <Button testID="unpin" label="Unpin" onPress={() => setPendingPin(key, false)} />
      <Button testID="fail" label="The write fails" onPress={() => setPendingPin(key, null)} />
      <Button testID="saved" label="The write is saved" onPress={() => {
        useGlobalSessionsStore.setState({ activeSessions: [session("listed", false)] });
        setPendingPin(key, null);
      }} />
      <Text>{() => `pinned ${["listed", "native-only"].filter((id) => isSessionPinned(ids(), DIRECTORY, id)).join(" ")}`}</Text>
    </View>
  );
}

mount(() => <Pins />);
