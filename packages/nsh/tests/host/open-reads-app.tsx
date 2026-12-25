import { mount, signal, Text, View } from "nsh";

import { delay } from "@/lib/timing/delay";

import { afterPageShows, readMark, trackRead, whenReadsSettle } from "../../src/host/open-reads";

const state = signal("idle");
const order = signal("not refreshed");
const first = Promise.withResolvers<void>();
const second = Promise.withResolvers<void>();
const never = new Promise<void>(() => {});

let sendBody = () => {};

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
  body: () => {
    const mark = readMark();
    const body = new ReadableStream({ start: (stream) => { sendBody = () => { stream.enqueue(new TextEncoder().encode('{"ok":true}')); stream.close(); }; } });
    void trackRead("/api/agent", Promise.resolve(new Response(body))).then((response) => response.clone().json()).then(() => trackRead("/api/config", second.promise));
    wait("body", mark, 600_000);
  },
  plugins: () => {
    const mark = readMark();
    const ask = async (data: string[]) => (await trackRead("/api/plugin?location=x", Promise.resolve(Response.json({ data })))).text();
    void ask([]).then(() => delay(25)).then(() => {
      order.set(`asked again when ${state()}`);
      return ask(["ready"]);
    });
    wait("plugins", mark, 600_000);
  },
  send: () => sendBody(),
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
  behind: () => {
    wait("behind", readMark(), 600_000);
    void trackRead("/api/config", second.promise);
    afterPageShows(() => order.set(`refreshed when ${state()}`));
  },
  held: () => {
    wait("held", readMark(), 600_000);
    let frames = 0;
    requestAnimationFrame(() => { frames += 1; });
    afterPageShows(() => order.set(`refreshed when ${state()} after ${frames} frame`));
  },
  alone: () => { afterPageShows(() => order.set("refreshed alone")); },
  gone: () => { afterPageShows(() => order.set("refreshed gone"))(); },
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
    <Text>{order()}</Text>
    {Object.entries(actions).map(([name, act]) => <View testID={name} role="button" onPress={act}><Text>{`do ${name}`}</Text></View>)}
  </View>
));
