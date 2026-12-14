import { Storage, Text, View, mount } from "nsh";
import { useEffect, useState } from "react";

import { keepUnchangedPaths } from "../../src/app/git/review-scope";
import { useHook } from "../../src/state/hooks/use-hook";
import { FETCH_PATHS_KEY } from "./git-fetch-paths-keys";

let report: ((paths: ReadonlySet<string>) => void) | undefined;
let fetches = 0;

function Host() {
  const value = useHook(() => {
    const [fetchPaths, setFetchPaths] = useState<ReadonlySet<string>>(() => new Set(["src/a.ts"]));
    report = (paths) => setFetchPaths((previous) => keepUnchangedPaths(previous, paths));
    useEffect(() => {
      fetches += 1;
      void Storage.setItem(FETCH_PATHS_KEY, String(fetches));
    }, [fetchPaths]);
    return [...fetchPaths].join(",");
  });
  return <Text testID="paths">{value()}</Text>;
}

mount(() => (
  <View>
    <Host />
    <View testID="same" role="button" accessibilityLabel="same" onPress={() => report?.(new Set(["src/a.ts"]))}>
      <Text>same</Text>
    </View>
    <View testID="other" role="button" accessibilityLabel="other" onPress={() => report?.(new Set(["src/b.ts"]))}>
      <Text>other</Text>
    </View>
  </View>
));
