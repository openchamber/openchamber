import { expect, open, test } from "nsh/test";

const fixture = async () => {
  const app = await open("./use-message-list-handle-app.tsx", { clock: {} });
  app.clock?.pause();
  return app;
};

test("a jump to a message lands it 50 points down and follows its row while earlier rows grow", async () => {
  const app = await fixture();
  await app.press("id:message-a2");
  expect(app.texts()).toContain("Report: true");
  expect(app.texts()).toContain("Offset: 1110");
  await app.press("id:grow-first");
  await app.clock?.runFor(34);
  expect(app.texts()).toContain("Offset: 1260");
});

test("a user scroll intent or changed session stops anchor correction", async () => {
  for (const stop of ["wheel", "change-session"]) {
    const app = await fixture();
    await app.press("id:message-a2");
    expect(app.texts()).toContain("Offset: 1110");
    await app.press(`id:${stop}`);
    await app.press("id:grow-first");
    await app.clock?.runFor(34);
    expect(app.texts()).toContain("Offset: 1110");
  }
});

test("reveals the quote's folds, skips an absent message, and restores a recorded anchor", async () => {
  const app = await fixture();
  await app.press("id:capture");
  expect(app.texts()).toContain('Report: {"messageId":"a3","offsetTop":-200}');
  await app.press("id:missing");
  expect(app.texts()).toContain("Report: false");
  await app.press("id:quote");
  expect(app.texts()).toContain("Folds: outer,tools");
  expect(app.texts()).toContain("Offset: 2150");
  await app.press("id:restore");
  expect(app.texts()).toContain("Report: moved");
  expect(app.texts()).toContain("Offset: 1084");
  await app.press("id:turn");
  expect(app.texts()).toContain("Offset: 560");
  await app.press("id:bottom");
  expect(app.texts()).toContain("Offset: 3000");
});
