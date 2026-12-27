import "../../src/host/install";

import { cleanup, effect, mount, signal, Storage, Text, untracked, View } from "nsh";
import { Data, DesktopHosts, Routes, ServerSwitch } from "openchamber-native";

import { refreshRuntimeUrlAuthToken } from "@/lib/runtime-auth";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { getRuntimeUrlResolver } from "@/lib/runtime-url";

import { followServerConnection, serverConnection, shownConnection } from "../../src/app/connection/server-connection";
import { status } from "../../src/sources/desktop-data";
import { tunnelCommands } from "../../src/desktop/tunnels";
import { bridgeRuntimeAPIs, openConnectedSocket } from "../../src/state/runtime-apis-bridge";
import { addPendingPrompt, pendingPrompts } from "../../src/chat/pending-prompts";
import { captureRuntimeInstance, getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from "../../src/state/runtime-switch";

const FIRST = "http://first.test";
const lines = signal<string[]>([]);
const say = (line: string) => lines.set([...untracked(lines), line]);

const save = (locked: string, slow: { url: string; clientToken: string } | null = { url: "http://slow.test", clientToken: "token-slow" }) => {
  const hosts = [
    { id: "a", label: "A", url: "http://a.test", clientToken: "token-a", requestHeaders: { "X-Door": "door-a" } },
    { id: "b", label: "B", url: "http://b.test", clientToken: "token-b" },
    { id: "locked", label: "Locked", url: locked },
    { id: "dead", label: "Dead", url: "http://dead.test", clientToken: "token-dead" },
    { id: "other", label: "Other", url: "http://other.test" },
    ...(slow ? [{ id: "slow", label: "Slow", ...slow }] : []),
    { id: "twin", label: "Twin", url: "http://a.test", clientToken: "token-twin" },
    { id: "nameless", label: "Nameless", url: "http://nameless.test", clientToken: "token-nameless", requestHeaders: { "X-Door": "door-nameless" } },
  ];
  if (!slow) DesktopHosts.removeHost("slow");
  for (const host of hosts) DesktopHosts.saveHost(JSON.stringify(host));
};
DesktopHosts.setDefault("local");
save("http://locked.test");
Data.connect(FIRST, null, "token-first");
switchRuntimeEndpoint({ apiBaseUrl: FIRST, runtimeKey: "local" });

const fileAddress = () => getRuntimeUrlResolver().authenticatedAsset("/api/fs/raw", { path: "/clip.mp4" });

const turn = () => Storage.getItem("none");

const go = async (id: string) => {
  const outcome = await ServerSwitch.switchTo(id);
  say(`${id}:${outcome.status}`);
};

let onLeaving: (() => void) | null = null;
const whenLeaving = (run: () => void) => { onLeaving = run; };

const steps = {
  move: () => { save("http://moved.test"); say("moved"); },
  a: () => void go("a"),
  b: () => void go("b"),
  locked: () => void go("locked"),
  dead: () => void go("dead"),
  other: () => void go("other"),
  gone: () => void go("gone"),
  nameless: () => void go("nameless"),
  race: () => { void go("slow"); void turn().then(() => go("b")); },
  cancel: () => { void go("slow"); void turn().then(() => ServerSwitch.cancel()); },
  "sign-in": () => void ServerSwitch.signIn("right", false, "00000000-0000-4000-8000-000000000000").then((answer) => say(`signed:${answer}`)),
  "sign-in-wrong": () => void ServerSwitch.signIn("wrong", false, "00000000-0000-4000-8000-000000000000").then((answer) => say(`signed:${answer}`)),
  "slow-renewed": () => { void go("slow"); void turn().then(() => save("http://locked.test", { url: "http://slow.test", clientToken: "token-renewed" })); },
  "slow-removed": () => { void go("slow"); void turn().then(() => save("http://locked.test", null)); },
  "slow-renewed-late": () => {
    whenLeaving(() => save("http://locked.test", { url: "http://slow.test", clientToken: "token-renewed" }));
    void go("slow");
  },
  overlap: () => {
    whenLeaving(() => void go("b"));
    void go("a");
  },
  "own-port": () => {
    switchRuntimeEndpoint({ apiBaseUrl: FIRST, filesBaseUrl: "http://own-port.test", runtimeKey: "ssh", sshForwarded: true });
    switchRuntimeEndpoint({ apiBaseUrl: FIRST, runtimeKey: "ssh" });
    void runtimeFetch("/api/own-port").then(() => fetch(`${getRuntimeUrlResolver().api("/api/own-port-url")}`)).then(() => say("own-port asked"), (error: Error) => say(`own-port:${error.message}`));
  },
  file: () => void refreshRuntimeUrlAuthToken().then(() => say(`file:${fileAddress()}`), (error: Error) => say(`file:${error.message}`)),
  "old-sockets": () => {
    for (const kind of ["terminalSocket", "guestSurfaceSocket", "dictationSocket"] as const) {
      void Routes[kind](`ws://a.test/${kind}`, untracked(serverConnection).number - 1)
        .then(() => say(`${kind}:open`), (error: Error) => say(`${kind}:${error.message}`));
    }
  },
  sockets: () => {
    const opened = async () => ({ read: () => new Promise(() => undefined), close: async () => undefined });
    Object.assign(Routes, { guestSurfaceSocket: opened, dictationSocket: opened });
    for (const kind of ["guest-surface", "dictation"] as const) {
      const socket = openConnectedSocket("ws://first.test/socket", kind);
      socket.onopen = () => say(`open:${kind}`);
      socket.onclose = () => say(`closed:${kind}`);
    }
  },
  burst: () => {
    const got: number[] = [];
    let waiting = 0;
    const write = async (frame: Uint8Array) => {
      if (waiting === 8) throw new Error("WebSocket command queue is full");
      waiting += 1;
      await turn();
      waiting -= 1;
      got.push(frame[0]!);
    };
    Object.assign(Routes, { terminalSocket: async () => ({ write, read: () => new Promise(() => undefined), close: async () => { got.push(-1); } }) });
    const socket = openConnectedSocket("ws://first.test/socket", "terminal");
    socket.onerror = () => say("burst:lost");
    socket.onclose = () => say(`burst:${got.join(" ")}`);
    socket.onopen = () => {
      for (let letter = 0; letter < 40; letter += 1) socket.send(new Uint8Array([letter]));
      socket.close();
    };
  },
  "space-port": () => void tunnelCommands("w").get("desktop_dev_tunnel_open")?.({ baseUrl: FIRST, port: 3000, spaceId: "0123456789ab" })
    .then(() => say("space-port"), (error: Error) => say(`space-port:${error.message}`)),
  "two-steps": () => {
    const current = captureRuntimeInstance();
    addPendingPrompt({
      sessionID: "s",
      message: { id: "m", role: "user", time: { created: 1 } },
      parts: [{ id: "p", type: "text", messageID: "m", text: "for a" }],
    });
    const send = async () => {
      await fetch("/api/first", { method: "POST", body: "1" });
      await fetch("/api/second", { method: "POST", body: "2" });
    };
    void send().then(() => say("sent"), (error: Error) => say(`send:${error.name}`))
      .then(() => say(`instance:${current()} pending:${untracked(pendingPrompts).length}`));
    void turn().then(() => go("a"));
  },
  late: () => {
    void fetch("/api/late").then(async (answer) => say(`read:${await answer.text()}`), (error: Error) => say(`read:${error.name}`));
    void turn().then(() => go("twin"));
  },
};

function Screen() {
  bridgeRuntimeAPIs();
  void runtimeFetch("/api/guests/x/icon.svg").catch(() => {});
  const key = untracked(getRuntimeKey);
  say(`up:${key}:${getRuntimeApiBaseUrl()}`);
  say(`at first:${fileAddress()}`);
  cleanup(() => say(`down:${key}:now ${untracked(getRuntimeKey)}`));
  return <Text testID="screen">{`screen=${key} ${untracked(serverConnection).auth ? "sign-in" : "open"}`}</Text>;
}

function App() {
  followServerConnection();
  effect(() => {
    if (!serverConnection().leaving) return;
    const run = onLeaving;
    onLeaving = null;
    run?.();
  });
  return (
    <View class="flex-1">
      {() => shownConnection() === null ? <Text testID="leaving">leaving</Text> : untracked(() => <Screen />)}
      <Text testID="server">{() => `server=${status().server}`}</Text>
      <Text testID="lines">{() => `lines=${lines().join("\n")}`}</Text>
      {Object.entries(steps).map(([id, onPress]) => (
        <View testID={id} role="button" onPress={onPress} class="h-6 w-32"><Text>{id}</Text></View>
      ))}
    </View>
  );
}

mount(App);
