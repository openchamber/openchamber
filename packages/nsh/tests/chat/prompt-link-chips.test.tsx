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
  expect(texts).toContain("See openchamber://session/ses_1 and \ufffchttps://github.com/o/r/issues/7");
});

test("a prompt keeps its typed lines and names its skills and files", async () => {
  const app = await open("./prompt-link-chips-app.tsx", { platform: "macos" });
  const height = (id: string) => app.layout(`id:${id}`)?.height ?? 0;
  expect(height("folded")).toBeGreaterThan(23 * 2.5);
  expect(height("lines")).toBeGreaterThan(height("folded"));
  expect(height("named")).toBeGreaterThan(23 * 1.5);
  expect(app.count("id:prompt-skill-chip")).toBe(1);
  expect(app.count("id:prompt-file-chip")).toBe(2);
});

test("a chip stands for its file's card once the message has the file", async () => {
  const app = await open("./prompt-link-chips-app.tsx", { platform: "macos" });
  expect(app.accessibility("id:covering")?.name).toBe("none");
  await app.press("id:pasted-arrives");
  expect(app.accessibility("id:covering")?.name).toBe("notes.md");
  await app.press("id:file-arrives");
  expect(app.accessibility("id:covering")?.name).toBe("notes.md");
});
