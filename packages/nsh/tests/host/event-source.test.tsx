import { expect, open, test } from "nsh/test";

type Header = { name: string; value: string };
type Step = { kind: string; status?: number; contentType?: string; bytes?: number[]; message?: string };

const bytes = (text: string): Step => ({ kind: "bytes", bytes: [...new TextEncoder().encode(text)] });
const opened = (status: number, contentType: string): Step => ({ kind: "open", status, contentType });
const END: Step = { kind: "end" };

const SCRIPTS: Step[][][] = [
  [
    [opened(200, "text/event-stream; charset=utf-8")],
    [bytes(": a comment\r\ndata: hel")],
    [bytes("lo\r")],
    [bytes("\nid: 7\n\nevent: ping\ndata: a\ndata: b\n\n")],
    [bytes("retry: 5\ndata: never dispatched")],
    [END],
  ],
  [[opened(200, "text/event-stream")], [bytes("data: again\n\n")], [END]],
  [[opened(200, "text/event-stream")], [bytes("data: x\n\n"), bytes("data: y\n\n")], [END]],
  [[opened(503, "text/plain")]],
  [[opened(200, "application/json")]],
  [[opened(200, "text/event-stream")], [END]],
];

test("EventSource reads a server path's event stream through the native route stream, as a browser parses it", async () => {
  const paths: string[] = [];
  const sentHeaders: Header[][] = [];
  const closed: number[] = [];
  const reads = new Map<number, number>();
  const app = await open("./event-source-app.tsx", {
    modules: {
      "openchamber-native": {
        "Routes.openStream": (path: string, headers: Header[]) => {
          paths.push(path);
          sentHeaders.push(headers);
          return paths.length;
        },
        "Routes.readStream": (id: number) => {
          const read = reads.get(id) ?? 0;
          reads.set(id, read + 1);
          return SCRIPTS[id - 1]?.[read] ?? [];
        },
        "Routes.closeStream": (id: number) => {
          closed.push(id);
          return null;
        },
      },
    },
  });
  await app.waitUntil(() => app.storage().done === "yes");
  const results = app.storage();

  expect(JSON.parse(results.events ?? "[]")).toEqual([
    "open 1",
    "message hello 7 http://nsh.invalid",
    "ping \"a\\nb\" 7",
    "error 0",
    "open 1",
    "message again 7 http://nsh.invalid",
    "error 0",
  ]);
  expect(results.fetched).toBe("200 text/event-stream \"data: x\\n\\ndata: y\\n\\n\"");
  expect(results.refused).toBe("503 true");
  expect(JSON.parse(results.failed ?? "[]")).toEqual(["error 2"]);
  expect(results.constants).toBe("0 1 2 2");
  expect(paths).toEqual(["/api/openchamber/events?control=1", "/api/openchamber/events?control=1", "/api/openchamber/events", "/api/openchamber/events", "/api/openchamber/events", "/api/openchamber/sessions/ses_1/tool-events?control=1"]);
  expect(closed).toContain(4);
  expect(sentHeaders[0]).toContainEqual({ name: "accept", value: "text/event-stream" });
  expect(sentHeaders[0]?.some((header) => header.name === "last-event-id")).toBe(false);
  expect(sentHeaders[1]).toContainEqual({ name: "last-event-id", value: "7" });
  expect(sentHeaders[2]).toContainEqual({ name: "x-opencode-directory", value: "/repo" });
});
