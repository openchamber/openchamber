import { expect, open, test } from "nsh/test";

const long = "user-message-msg_25d1e0148001Dvt7Y2sRpHQEgc";
const toggle = `id:${long}-toggle`;

test("turning collapsible prompts off and on again with the transcript mounted brings Show more back", async () => {
  const app = await open("./show-more-app.tsx", {
    platform: "macos", width: 1280, height: 2400, host: { params: { fixtures: "tests/fixtures/transcript-small" } },
  });
  await app.waitFor(toggle);
  expect(app.layout(`id:${long}-text`)?.height).toBe(46);
  const folding = app.count("Show more");

  await app.press("id:flip-collapsible");
  await app.waitUntil(() => app.count(toggle) === 0, { timeout: 2000 });
  expect(app.layout(`id:${long}-text`)?.height).toBeGreaterThan(46);

  await app.press("id:flip-collapsible");
  await app.waitFor(toggle);
  expect(app.accessibility(toggle)?.name).toBe("Show more");
  await app.waitUntil(() => app.count("Show more") === folding, { timeout: 2000 });
  expect(app.layout(`id:${long}-text`)?.height).toBe(46);
  await app.press(`id:${long}-text`);
  await app.waitUntil(() => app.accessibility(toggle)?.name === "Show less", { timeout: 2000 });
});

test("a folded prompt shows two whole lines when the chat text is larger", async () => {
  const app = await open("./show-more-app.tsx", {
    platform: "macos", width: 1280, height: 2400, host: { params: { fixtures: "tests/fixtures/transcript-small" } },
  });
  await app.waitFor(toggle);
  await app.press("id:chat-150");
  await app.waitUntil(() => app.layout(`id:${long}-text`)?.height === 68, { timeout: 2000 });
});
