import { expect, open, test } from "nsh/test";

const long = "user-message-msg_25d1e0148001Dvt7Y2sRpHQEgc";
const toggle = `id:${long}-toggle`;

test("turning collapsible prompts off and on again with the transcript mounted brings Show more back", async () => {
  const app = await open("./show-more-app.tsx", {
    platform: "macos", width: 1280, height: 2400, host: { params: { fixtures: "tests/fixtures/transcript-small" } },
  });
  await app.waitFor(toggle);
  expect(app.layout(`id:${long}-text`)?.height).toBe(48);

  await app.press("id:flip-collapsible");
  await app.waitUntil(() => app.count(toggle) === 0, { timeout: 2000 });
  expect(app.layout(`id:${long}-text`)?.height).toBeGreaterThan(48);

  await app.press("id:flip-collapsible");
  await app.waitFor(toggle);
  expect(app.accessibility(toggle)?.name).toBe("Show more");
  expect(app.layout(`id:${long}-text`)?.height).toBe(48);
  await app.press(`id:${long}-text`);
  await app.waitUntil(() => app.accessibility(toggle)?.name === "Show less", { timeout: 2000 });
});
