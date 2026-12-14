import { expect, open, test } from "nsh/test";

import { probeCount } from "../helpers/open-unit";

const EDITOR = "id:rerun-editor";
const SEND = "label:Send message";

test("typing that changes what the composer form shows keeps the editor's host and its focus", async () => {
  const app = await open("./composer-form-rerun-app.tsx", { platform: "macos", width: 1280, height: 800 });
  await app.waitFor(EDITOR);
  expect(app.enabled("label:Type a message first")).toBe(false);
  expect(probeCount(app, "editor-host")).toBe(1);

  await app.type(EDITOR, "a");
  await app.waitUntil(() => app.count(SEND) === 1 && app.enabled(SEND));
  await app.keyboard.press("b");

  expect(app.value(EDITOR)).toBe("ab");
  expect(probeCount(app, "editor-host")).toBe(1);
  expect(probeCount(app, "editor-focus")).toBe(1);
  expect(probeCount(app, "editor-blur")).toBe(0);
  expect(app.count("id:composer-form-surface")).toBe(1);
});
