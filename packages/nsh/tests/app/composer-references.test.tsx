import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";

const INPUT = "id:composer-input";
const calls = (app: App) => (app.storage()[PROBE_KEY] ?? "").split("\n");
const openApp = async () => {
  const app = await open("./composer-references-app.tsx", { platform: "macos", width: 1280, height: 900, modules: { "openchamber-native": { "Data.prompt": () => undefined } } });
  await app.waitFor("id:composer-form-footer");
  return app;
};
const linked = async (app: App) => {
  await app.press("id:report");
  return calls(app).filter((call) => call.startsWith("linked:")).slice(-2);
};

test("an issue handed to the open chat lands in its text beside what is typed", async () => {
  const app = await openApp();
  await app.type(INPUT, "look at");
  await app.press("id:hand-here");
  await app.waitUntil(() => (app.value(INPUT) ?? "").includes("issues/21"));
  expect(app.value(INPUT)?.trim()).toBe("look at https://github.com/acme/app/issues/21");
  expect(await linked(app)).toEqual(["linked:ses_1:21", "linked:ses_2:"]);
});

test("an issue handed to another chat waits for that chat", async () => {
  const app = await openApp();
  await app.type(INPUT, "mine");
  await app.press("id:hand-second");
  expect(app.value(INPUT)).toBe("mine");
  await app.press("id:switch");
  await app.waitUntil(() => (app.value(INPUT) ?? "").includes("issues/22"));
  expect(await linked(app)).toEqual(["linked:ses_1:", "linked:ses_2:22"]);
  await app.press("id:switch");
  await app.waitUntil(() => app.value(INPUT) === "mine");
});

test("an item from an extension lands in the open chat", async () => {
  const app = await openApp();
  await app.press("id:guest");
  await app.waitUntil(() => (app.value(INPUT) ?? "").includes("https://tasks.example/T-1"));
  expect(await linked(app)).toEqual(["linked:ses_1:guest", "linked:ses_2:"]);
});

test("a read link sends its issue only with a text that holds the link", async () => {
  const app = await openApp();
  await app.press("id:read-link");
  expect(calls(app).filter((call) => /^(taken|plain):/.test(call))).toEqual(["taken:Body of 30", "plain:0"]);
});

test("a sent issue is recorded among the sources of its chat", async () => {
  const app = await openApp();
  await app.press("id:hand-here");
  await app.waitUntil(() => (app.value(INPUT) ?? "").includes("issues/21"));
  await app.type(INPUT, " please");
  await app.keyboard.press("enter");
  await app.waitUntil(() => calls(app).some((call) => call.startsWith("saved:")));
  expect(calls(app).filter((call) => call.startsWith("saved:"))).toEqual(["saved:ses_1:issues/21"]);
});

test("an issue handed to a collapsed phone composer lands in its text", async () => {
  const app = await open("./composer-references-app.tsx", { platform: "ios", width: 390, height: 844 });
  await app.waitFor("id:hand-here");
  expect(app.count(INPUT)).toBe(0);
  await app.press("id:hand-here");
  await app.waitUntil(() => app.texts().some((text) => text.includes("issues/21")));
  expect(await linked(app)).toEqual(["linked:ses_1:21", "linked:ses_2:"]);
});

test("a link put into a composer without its field keeps the draft that was opened selected", async () => {
  const app = await openApp();
  await app.press("id:closed");
  await app.press("id:put-link");
  await app.press("id:closed-text");
  expect(calls(app).filter((call) => call.startsWith("closed:"))).toEqual(["closed:look at https://github.com/acme/app/issues/40"]);
});

test("an item's chip in another machine's chat never opens this computer's extension with the same id", async () => {
  const app = await openApp();
  await app.press("id:machine-chip");
  await app.waitUntil(() => app.texts().some((text) => text.includes("not available here")));
  expect(calls(app).filter((call) => call.startsWith("opened-here:"))).toEqual(["opened-here:false"]);
});

test("an item goes to the chat it was meant for when a side chat is open beside the main one", async () => {
  const app = await openApp();
  await app.press("id:show-side");
  await app.press("id:guest");
  await app.waitUntil(async () => (await linked(app))[0] === "linked:ses_1:guest");
  expect(await linked(app)).toEqual(["linked:ses_1:guest", "linked:ses_2:"]);
  await app.press("id:guest-side");
  await app.waitUntil(async () => (await linked(app))[1] === "linked:ses_2:guest");
  expect(await linked(app)).toEqual(["linked:ses_1:guest", "linked:ses_2:guest"]);
});

test("a side chat from another folder offers that folder's agents", async () => {
  const app = await openApp();
  await app.press("id:show-side-elsewhere");
  await app.waitUntil(() => app.count("other-agent") === 1);
  const mainOnly = app.count("live-agent");
  await app.press("other-agent");
  await app.waitUntil(() => app.count("other-agent") === 2);
  expect(app.count("live-agent")).toBe(mainOnly);
});
