import { mount, signal, Text, View } from "nsh";

import { readMark, trackRead, whenReadsSettle } from "../../src/host/open-reads";

const state = signal("idle");
const first = Promise.withResolvers<void>();
const second = Promise.withResolvers<void>();
const never = new Promise<void>(() => {});

const wait = (name: string, mark: number, limit: number) => {
  state.set("waiting");
  whenReadsSettle(mark, limit, () => state.set(`whole ${name}`));
};
const actions = {
  chained: () => {
    const mark = readMark();
    void trackRead("/api/agent", first.promise).then(() => trackRead("/api/config", second.promise));
    wait("chained", mark, 600_000);
  },
  first: () => first.resolve(),
  second: () => second.resolve(),
  internet: () => {
    void trackRead("/api/agent", never);
    const mark = readMark();
    void trackRead("/api/openchamber/release-notes?version=1", never);
    wait("internet", mark, 600_000);
  },
  limit: () => {
    const mark = readMark();
    void trackRead("/api/config", never);
    wait("limit", mark, 40);
  },
  dropped: () => {
    const mark = readMark();
    void trackRead("/api/config", never);
    state.set("waiting again");
    whenReadsSettle(mark, 40, () => state.set("whole dropped"))();
  },
};

mount(() => (
  <View>
    <Text>{state()}</Text>
    {Object.entries(actions).map(([name, act]) => <View testID={name} role="button" onPress={act}><Text>{`do ${name}`}</Text></View>)}
  </View>
));
