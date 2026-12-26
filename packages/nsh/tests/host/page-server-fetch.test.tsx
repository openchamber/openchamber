import { expect, open, test } from "nsh/test";

const models = '{"a":{"id":"a","models":{"m":{"id":"m","limit":{"context":1}}}},"b":{"id":"b","models":{"n":{"id":"n","limit":{"context":1}}}}}';

test("a page asks its own server without the engine, and only after its first chat and once it is told that the server is its own", async () => {
  const bridged: string[] = [];
  const app = await open("./page-server-fetch-app.tsx", {
    modules: { "openchamber-native": {
      "Routes.connectedBase": () => "https://page.test",
      "Routes.request": (method: string, path: string) => {
        bridged.push(`${method} ${path}`);
        return { status: 200, headers: [], body: [...new TextEncoder().encode('"engine"')] };
      },
    } },
  });
  await app.waitUntil(() => app.storage().done === "yes");
  const results = app.storage();
  expect(results.untold).toBe('200 "engine"');
  expect(results.early).toBe('200 "engine"');
  expect(results.elsewhere).toBe('200 "engine"');
  expect(results.own).toBe('200 "page"');
  expect(results.models).toBe(`${models} true`);
  expect(results.write).toBe("written");
  expect(results.moved).toBe("error Error: GET /api/moved: the server answered with a redirect");
  expect(results.missing).toBe("404");
  expect(results.aborted).toMatch(/^error AbortError/);
  expect(results.sent).toBe([
    "GET https://page.test/api/config x-opencode-directory manual",
    "GET https://page.test/api/openchamber/models-metadata  manual",
    "POST https://page.test/api/write content-type manual",
    "GET https://page.test/api/moved  manual",
    "GET https://page.test/api/missing  manual",
  ].join("; "));
  expect(bridged).toEqual(["GET /api/config", "GET /api/config", "GET /api/config"]);
});
