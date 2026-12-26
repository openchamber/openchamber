import { describe, expect, open, test } from "nsh/test";

type Step = [window: string, command: string, args?: Record<string, string>];

async function run(steps: Step[]): Promise<string[]> {
  const app = await open("./host-windows-app.tsx", {
    platform: "macos",
    host: { params: { steps: JSON.stringify(steps.map(([window, command, args = {}]) => ({ window, command, args }))) } },
  });
  await app.waitUntil(() => /(^|\n)(done|failed:.*)$/.test(app.texts().join("\n")));
  return app.texts().join("\n").split("\n").filter((line) => line !== "done")
    .map((line) => line.startsWith('start {"kind":"mini-chat","sessionId":"s1"') ? "start mini-chat" : line);
}

const on = (window: string, runtimeKey: string): Step => [window, "desktop_set_window_runtime_key", { runtimeKey }];
const session = (runtimeKey: string): Step => ["main", "desktop_open_host_session", { runtimeKey, sessionId: "s1" }];
const startsOn = (hostId: string) => `start ${JSON.stringify({ kind: "app", host: hostId })}`;
const OPENED = 'answer {"opened":true}';

describe("windows on several servers", () => {
  test("a session of another server opens in a window there, a new one only when there is none", async () => {
    expect(await run([on("main", "local"), session("host:b"), session("host:b"), on("window-1", "host:b~2"), session("host:b")]))
      .toEqual([startsOn("b"), OPENED, OPENED, OPENED]);
    expect(await run([on("main", "host:b"), session("host:b")])).toEqual([
      'main openchamber:open-session {"sessionId":"s1","runtimeKey":"host:b","routed":true}', OPENED,
    ]);
    expect(await run([on("main", "local"), session("host:b"), ["window-1", "closes"], session("host:b")]))
      .toEqual([startsOn("b"), OPENED, startsOn("b"), OPENED]);
  });

  test("a window that went to another server no longer counts for the one it was opened on", async () => {
    expect(await run([on("main", "local"), session("host:b"), on("window-1", "host:a"), session("host:b")]))
      .toEqual([startsOn("b"), OPENED, startsOn("b"), OPENED]);
  });

  test("a server that is not saved opens nothing", async () => {
    expect(await run([on("main", "local"), session("host:gone"), session("url:http://a.test")]))
      .toEqual(['answer {"opened":false}', 'answer {"opened":false}']);
  });

  test("Open in new window always opens one", async () => {
    expect(await run([on("main", "host:b"), ["main", "desktop_new_window_for_host", { hostId: "b" }], ["main", "desktop_new_window_for_host", { hostId: "local" }]]))
      .toEqual([startsOn("b"), startsOn("local")]);
  });

  test("a mini chat is on the server of the window it was opened from, and hands its session to a window there", async () => {
    const chat = (window: string): Step => [window, "desktop_open_session_mini_chat_window", { sessionId: "s1" }];
    const handOver = (window: string): Step => [window, "desktop_focus_main_window", { sessionId: "s1", directory: "/repo" }];
    expect(await run([
      on("main", "local"), session("host:b"), on("window-1", "host:b"),
      chat("window-1"), on("mini-chat-2", "host:b"), chat("window-1"),
      chat("main"), on("mini-chat-3", "local"),
      handOver("mini-chat-2"), handOver("mini-chat-3"),
    ])).toEqual([
      startsOn("b"), OPENED, "start mini-chat", "start mini-chat",
      'answer {"focused":true}',
      'main openchamber:open-session {"sessionId":"s1","directory":"/repo"}', 'answer {"focused":true}',
    ]);
  });
});
