import { effect, mount, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { useConnectionRecoveryStore as sharedStore } from "@/components/connection/connectionRecovery";
import {
  hasReachedCurrentServer,
  isChatActionUnavailable,
  registerConnectionNoticeHost,
  useChatActionUnavailable,
  useConnectionNoticeHost,
  useConnectionRecoveryStore,
  useReachedCurrentServer,
} from "../../../../src/ported/components/connection/connectionRecovery";
import { useHook } from "../../../../src/state/hooks/use-hook";

function Fixture() {
  const first = signal<JSX.Element | null>(null);
  const second = signal<JSX.Element | null>(null);
  const host = useHook(useConnectionNoticeHost);
  const reached = useHook(useReachedCurrentServer);
  const offline = useHook(useChatActionUnavailable);
  let releaseFirst: (() => void) | undefined;
  let releaseSecond: (() => void) | undefined;
  const action = (id: string, run: () => void) => <View testID={id} role="button" onPress={run}><Text>{id}</Text></View>;
  effect(() => {
    const current = host();
    if (!current || !offline()) return;
    current(<Text>Reconnect to chat</Text>);
    return () => current(null);
  });
  return (
    <View>
      <Text>{`Reached: ${reached()}`}</Text>
      <Text>{`Unavailable: ${offline()}`}</Text>
      <Text>{`Has host: ${host() !== null}`}</Text>
      <View testID="first">{first()}</View>
      <View testID="second">{second()}</View>
      {action("reach", () => sharedStore.setState({ reached: true }))}
      {action("offline", () => useConnectionRecoveryStore.setState({ actionsUnavailable: true }))}
      {action("register-first", () => { releaseFirst = registerConnectionNoticeHost(first.set); })}
      {action("register-second", () => { releaseSecond = registerConnectionNoticeHost(second.set); })}
      {action("register-second-again", () => { registerConnectionNoticeHost(second.set); })}
      {action("release-first", () => releaseFirst?.())}
      {action("release-second", () => releaseSecond?.())}
      {action("reset", () => {
        sharedStore.setState({ reached: false, actionsUnavailable: false });
        if (hasReachedCurrentServer() || isChatActionUnavailable()) throw new Error("Recovery flags did not reset");
      })}
    </View>
  );
}

mount(() => <Fixture />);
