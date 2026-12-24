import "../../src/host/install";

import { effect, keymap, mount, signal, Text, View } from "nsh";

import { SessionNodeItem } from "../../src/ui/session-node-item";
import type { SessionNodeItemProps } from "../../src/ui/session-node-item";
import { fixtureRowProps, sessionNodeItemStates } from "../../src/ui/session-node-item.states";

type LiveState = NonNullable<SessionNodeItemProps["liveState"]>;

const settled = (): LiveState => ({
  turnActivity: null, isStreaming: false, isFailed: false, isZombie: false, waitingOnUser: false,
  hasPendingPermission: false, hasPendingForm: false, needsAttention: false, isSessionActionPending: false, isAiRenaming: false,
  showUnreadStatus: true, showStatusMarker: true, showActivityDuration: true,
});

function App() {
  const live = signal(settled());
  const change = signal(1);
  effect(() => keymap.bind({ f7: () => { live.set(settled()); change.set(change() + 1); } }, { when: "always", overFocused: true }));
  return (
    <View class="h-[200px] w-[320px] bg-sidebar text-foreground">
      <SessionNodeItem {...fixtureRowProps(sessionNodeItemStates[0])} alwaysShowActions liveState={live()} turnDuration={{ settledMs: 65_000 }}>{null}</SessionNodeItem>
      <Text>{`change:${change()}`}</Text>
    </View>
  );
}

mount(App);
