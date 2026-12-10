import { Storage, Text, View, mount, signal } from "nsh";

import { MODULES } from "./load-graph.modules";

export const RESULTS_KEY = "window-load-graph";

export const LOADING_KEY = "window-load-graph-loading";

export function runLoadGraph(): void {
  const done = signal(0);
  const failures: Record<string, string> = {};
  mount(() => (
    <View>
      <Text testID="loaded">{() => String(done())}</Text>
    </View>
  ));
  void (async () => {
    for (const [name, load] of MODULES) {
      await Storage.setItem(LOADING_KEY, name);
      const outcome = await load().then(() => "", (error: Error) => error.message.split("\n")[0]);
      if (outcome) failures[name] = outcome;
      done.update((count) => count + 1);
    }
    await Storage.setItem(RESULTS_KEY, JSON.stringify(failures));
  })();
}
