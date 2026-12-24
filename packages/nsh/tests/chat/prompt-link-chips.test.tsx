import { expect, open, test } from "nsh/test";

test("a prompt's links show as chips only when their session or issue came with it", async () => {
  const app = await open("./prompt-link-chips-app.tsx", { platform: "macos" });
  expect(app.accessibility("id:both-links")?.name).toBe("openchamber://session/ses_1 https://github.com/o/r/issues/7");
  expect(app.count("id:prompt-session-chip")).toBe(1);
  expect(app.count("id:prompt-reference-chip")).toBe(1);
  const texts = app.texts().join("\n");
  expect(texts).toContain("Badge rework");
  expect(texts).toContain("Pick a model");
  expect(texts).toContain("openchamber://session/ses_2");
  expect(app.accessibility("id:bare-links")?.name).toBe("none");
  expect(texts).toContain("See openchamber://session/ses_1 and https://github.com/o/r/issues/7");
});
