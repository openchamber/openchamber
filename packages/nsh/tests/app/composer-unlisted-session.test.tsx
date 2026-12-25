import { expect, open, test } from "nsh/test";

const MODEL = "id:composer-model-model-trigger";

test("a chat the session list leaves out shows its own model and follows a change from outside", async () => {
  const app = await open("./composer-unlisted-session-app.tsx", { platform: "macos", width: 1280, height: 900 });
  await app.waitFor(MODEL);
  await app.waitUntil(() => app.texts(MODEL).some((text) => text.includes("Opus 5.5")));
  await app.press("id:switch-model");
  await app.waitUntil(() => app.texts(MODEL).some((text) => /mini/i.test(text)));
  expect(app.texts(MODEL).join(" ")).not.toContain("Opus");
});

test("a chat only its folder's records hold shows its own model too", async () => {
  const app = await open("./composer-unlisted-session-app.tsx", { platform: "macos", width: 1280, height: 900, params: { held: "folder" } });
  await app.waitFor(MODEL);
  await app.waitUntil(() => app.texts(MODEL).some((text) => text.includes("Opus 5.5")));
});
