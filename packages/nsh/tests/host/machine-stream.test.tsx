import { expect, open, test } from "nsh/test";

test("on the web a machine's event stream goes through the page, because the stream bridge carries only downloads", async () => {
  const bridged: string[] = [];
  const app = await open("./machine-stream-app.tsx", {
    platform: "web",
    modules: { "openchamber-native": { "Routes.openStream": (path: string) => { bridged.push(path); throw new Error("only file downloads"); } } },
  });
  await app.waitUntil(() => app.storage().done === "yes");
  expect(app.storage().machine).toBe("data: x\n\n");
  expect(JSON.parse(app.storage().page ?? "[]")).toEqual(["/api/openchamber/sessions/ses_1/tool-events?heartbeat=25000"]);
  expect(bridged).toEqual([]);
});
