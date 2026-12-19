import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";

const INPUT = "id:composer-input";
const SEND = "label:Send message";
const PANEL = "id:btw-panel";

const probeCalls = (app: App): string[] => (app.storage()[PROBE_KEY] ?? "").split("\n").filter(Boolean);

const sendText = async (app: App, text: string) => {
  await app.type(INPUT, text);
  await app.waitUntil(() => app.enabled(SEND));
  await app.press(SEND);
};

test("the mode button sets the pending question's mode, then the fork's, never the parent's", async () => {
  const app = await open("./composer-btw-app.tsx", { platform: "macos", width: 1280, height: 800, modules: { "openchamber-native": { "Data.followSide": () => undefined } } });
  await sendText(app, "/btw");
  await app.waitFor(PANEL);
  await app.press("id:composer-form-footer-permission");
  await sendText(app, "which mode?");
  await app.waitFor("id:btw-panel-toggle");
  expect(probeCalls(app).filter((call) => call.startsWith("start-mode:"))).not.toEqual(["start-mode:default"]);
  const before = probeCalls(app).length;
  await app.press("id:composer-form-footer-permission");
  await app.waitUntil(() => probeCalls(app).slice(before).includes("mode-of:ses_fork"));
  expect(probeCalls(app).slice(before)).toEqual(["mode-of:ses_fork"]);
});
