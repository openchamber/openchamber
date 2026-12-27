import { expect, open, test } from "nsh/test";

type Header = { name: string; value: string };
// Module stand-ins receive JSON: a Uint8Array arrives as an object with numeric keys.
type Call = { method: string; path: string; headers: Header[]; body: Record<string, number> | null };

const models = '{"a":{"id":"a","models":{"m":{"id":"m","limit":{"context":1}}}},"b":{"id":"b","models":{"n":{"id":"n","limit":{"context":1}}}}}';
const json = (text: string) => [...new TextEncoder().encode(text)];

test("packages/ui's fetch of a server path, or of a URL or Request on the page's own origin, goes to the route bridge; anything else to the network", async () => {
  const calls: Call[] = [];
  const downloads: Array<{ path: string; headers: Header[] }> = [];
  const reads = new Set<number>();
  const request = (method: string, path: string, headers: Header[], body: Call["body"]) => {
    calls.push({ method, path, headers, body });
    if (path.startsWith("/api/config/settings")) return { status: 200, headers: [{ name: "content-type", value: "application/json" }], body: json('{"theme":"dark"}') };
    if (path === "/api/openchamber/models-metadata") return { status: 200, headers: [], body: json(models) };
    if (path === "/api/session/abc") return { status: 200, headers: [], body: json('{"ok":true}') };
    if (path === "/api/binary") return { status: 200, headers: [], body: [0, 128, 255] };
    if (path.startsWith("/api/lost")) throw new Error(`${method} ${path}: The way to this server is closed`);
    if (path === "/api/unconnected") throw new Error("not connected");
    return { status: 404, headers: [], body: [] };
  };
  const app = await open("./route-bridge-app.tsx", {
    modules: { "openchamber-native": {
      "Routes.request": request,
      "Routes.openStream": (path: string, headers: Header[]) => {
        downloads.push({ path, headers });
        return downloads.length;
      },
      "Routes.readStream": (id: number) => {
        if (reads.has(id)) return [];
        reads.add(id);
        return [
          { kind: "open", status: 200, contentLength: "3" },
          { kind: "bytes", bytes: [0, 128, 255] },
          ...(id === 1 ? [{ kind: "end" }] : []),
        ];
      },
      "Routes.closeStream": () => null,
    } },
    network: { "https://example.test/health": { body: "outside" } },
  });
  await app.waitUntil(() => app.storage().done === "yes");
  const results = app.storage();
  expect(results.read).toBe('200 application/json {"theme":"dark"}');
  expect(results.models).toBe(`200 ${models} true`);
  expect(results.write).toBe('200 {"ok":true}');
  expect(results.binary).toBe("0,128,255");
  expect(results.download).toBe("3 0,128,255");
  expect(results.incomplete).toMatch(/^error TypeError/);
  expect(results.missing).toBe("404 false");
  expect(results.lost).toBe("error TypeError: Failed to fetch");
  expect(results.lostWrite).toBe("error TypeError: Failed to fetch");
  expect(results.unconnected).toBe("error Error: not connected");
  expect(results.aborted).toMatch(/^error AbortError/);
  expect(results.absolute).toBe("404");
  expect(results.request).toBe('200 {"ok":true}');
  expect(results.requestAborted).toMatch(/^error AbortError/);
  expect(results.requestDetached).toBe('200 {"ok":true}');
  expect(results.elsewhere).toBe("200 outside");

  expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
    "GET /api/config/settings?directory=%2Frepo",
    "GET /api/openchamber/models-metadata",
    "PATCH /api/session/abc",
    "GET /api/binary",
    "GET /api/missing",
    "GET /api/lost?path=%2Frepo",
    "POST /api/lost",
    "GET /api/unconnected",
    "GET /api/session/abc/message?directory=%2Frepo",
    "PATCH /api/session/abc",
    "GET /api/session/abc",
  ]);
  expect(calls[0].headers).toContainEqual({ name: "x-opencode-directory", value: "/repo" });
  expect(Object.values(calls[2].body ?? {})).toEqual(json('{"title":"Renamed"}'));
  expect(calls[8].headers).toContainEqual({ name: "x-opencode-directory", value: "/repo" });
  expect(downloads).toEqual([
    { path: "/api/fs/raw?path=download&download=true", headers: [{ name: "x-opencode-directory", value: "/repo" }] },
    { path: "/api/fs/raw?path=incomplete&download=true", headers: [{ name: "x-opencode-directory", value: "/repo" }] },
  ]);
  expect(Object.values(calls[9].body ?? {})).toEqual(json('{"title":"From a Request"}'));
  expect(app.requests().map((request) => request.url)).toEqual(["https://example.test/health"]);
});
