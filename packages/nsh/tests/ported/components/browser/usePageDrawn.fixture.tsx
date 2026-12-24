import { host, mount, signal, Text, View } from "nsh";

import { usePageDrawn } from "../../../../src/ported/components/browser/usePageDrawn";
import { useHook } from "../../../../src/state/hooks/use-hook";

function PageDrawnFixture() {
  const reveals = signal(0);
  const drawn = signal(false);
  const restored = signal(0);
  const listened = signal(0);
  const result = signal("");
  const ran = signal(0);
  let listener: (() => void) | undefined;
  let finish: (() => void) | undefined;
  let renderFrames: (() => void) | undefined;
  const action = useHook(() => usePageDrawn(
    { current: null },
    { current: null },
    () => {
      reveals.update((count) => count + 1);
      drawn.set(true);
      return () => drawn.set(false);
    },
    async () => {
      if (host.params.slowFrames) await new Promise<void>((resolve) => { renderFrames = resolve; });
      return !host.params.undrawn;
    },
    {
      captureFocusRestore: () => () => restored.update((count) => count + 1),
      subscribeUserInput: (callback) => {
        listened.update((count) => count + 1);
        listener = callback;
        return () => {
          listener = undefined;
          listened.update((count) => count - 1);
        };
      },
    },
  ));
  const start = (hold: boolean) => {
    const startedAt = Date.now();
    void action()(async (expiresAt) => {
      ran.update((count) => count + 1);
      if (hold) await new Promise<void>((resolve) => { finish = resolve; });
      return `drawn:${drawn()} deadline:${expiresAt - startedAt}`;
    }).then((line) => result.set(line), (error: Error) => result.set(error.message));
  };
  return (
    <View>
      <View testID="start" role="button" onPress={() => start(false)}><Text>Run while drawn</Text></View>
      <View testID="hold" role="button" onPress={() => start(true)}><Text>Wait for page input</Text></View>
      <View testID="user" role="button" onPress={() => listener?.()}><Text>Report user input</Text></View>
      <View testID="finish" role="button" onPress={() => finish?.()}><Text>Finish input</Text></View>
      <View testID="frames" role="button" onPress={() => renderFrames?.()}><Text>Frames drawn</Text></View>
      <Text>{`reveals:${reveals()} drawn:${drawn()} listens:${listened()} restored:${restored()} ran:${ran()}`}</Text>
      <Text>{result()}</Text>
    </View>
  );
}

mount(PageDrawnFixture);
