import { expect, open, test } from "nsh/test";

const openReply = () => open("./reply-pictures-app.tsx", { platform: "macos", width: 900, height: 900 });

test("a reply names its pictures and loads none from another site", async () => {
  const app = await openReply();
  const shown = app.texts();
  for (const name of ["plan.png", "named.png", "inline.png", "red.png", "green.png", "missing.png"]) {
    expect(shown.some((text) => text.includes(name))).toBe(true);
  }
  expect(shown.join("\n")).not.toContain("Named");
  expect(shown.filter((text) => text.includes("twice.png")).length).toBe(2);
  expect(app.count("role:image")).toBe(0);
  expect(app.accessibility("id:grants")?.name).toBe("0");
});

test("a finished reply shows the project's pictures, a pair side by side, and opens one large", async () => {
  const app = await openReply();
  await app.press("id:settle");
  await app.waitFor("label:green.png");
  expect(app.accessibility("id:grants")?.name).toBe("2");
  const texts = app.texts().join("\n");
  expect(texts).toContain("missing.png");
  expect(texts).toContain("plan.png");
  await app.press("label:green.png");
  await app.waitFor("id:reply-picture-preview");
});

test("a row reused for another reply asks for that reply's own picture", async () => {
  const app = await openReply();
  await app.press("id:settle");
  await app.waitFor("label:green.png");
  await app.press("id:recycle");
  await app.waitFor("id:asked-msg_part-next");
});
