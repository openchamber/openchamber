import { expect, open, test } from "nsh/test";

const start = () => open("./footer-facts-app.tsx", { platform: "macos", width: 700, height: 200 });

test("the facts under a reply hide in a narrow pane and come back with more room", async () => {
  const app = await start();
  const shown = () => ["model", "effort", "agent", "duration"].filter((part) => app.count(`id:row-${part}`) === 1);
  await app.press("id:add-agent");
  await app.waitFor("id:row-agent");
  expect(shown()).toEqual(["model", "effort", "agent", "duration"]);
  await app.press("id:narrow");
  await app.waitUntil(() => shown().join() === "model,duration");
  await app.press("id:wide");
  await app.waitUntil(() => shown().length === 4);
});

test("another model name of the same width and an agent that comes later still hide what does not fit", async () => {
  const app = await start();
  const shown = () => ["model", "effort", "agent", "duration"].filter((part) => app.count(`id:row-${part}`) === 1);
  await app.waitFor("id:row-effort");
  await app.press("id:same-width");
  await app.press("id:narrow");
  await app.waitUntil(() => shown().join() === "model,duration");
  await app.press("id:add-agent");
  await app.waitUntil(() => shown().join() === "model,duration");
  await app.press("id:wide");
  await app.waitUntil(() => shown().length === 4);
});
