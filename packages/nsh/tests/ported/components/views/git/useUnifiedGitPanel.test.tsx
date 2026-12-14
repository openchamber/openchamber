import { expect, open, test } from "nsh/test";

const fixture = () => open("./useUnifiedGitPanel.app.tsx", { width: 1_280, height: 760 });

test("wide mode follows the target width as the zone animates, then the measured width when it settles", async () => {
  const app = await fixture();
  await app.waitFor("text:wide");
  await app.press("id:narrow-animation");
  expect(app.texts()).toContain("narrow");
  expect(app.texts()).toContain("pin:480");
  await app.press("id:mid-animation");
  expect(app.texts()).toContain("narrow");
  expect(app.texts()).toContain("pin:480");
  await app.press("id:settle");
  expect(app.texts()).toContain("narrow");
  expect(app.texts()).toContain("pin:none");
  await app.press("id:measure-wide");
  expect(app.texts()).toContain("wide");
  await app.press("id:height-animation");
  expect(app.texts()).toContain("wide");
  expect(app.texts()).toContain("pin:none");
  await app.press("id:settle");
  expect(app.texts()).toContain("wide");
  await app.press("id:mobile");
  expect(app.texts()).toContain("narrow");
});

test("only manually chosen scopes become the default, while programmatic targets keep their own file and staging intent", async () => {
  const app = await fixture();
  expect(app.texts()).toContain("scope:working");
  await app.press("id:choose-branch");
  expect(app.texts()).toContain("remembered:branch");
  expect(app.texts()).toContain("change:branch");
  await app.press("id:show-turn");
  expect(app.texts()).toContain("scope:turn");
  expect(app.texts()).toContain("remembered:branch");
  await app.press("id:choose-commit");
  await app.press("id:pending-file");
  expect(app.texts()).toContain("scope:working");
  expect(app.texts()).toContain("focus:src/index.ts:false");
  expect(app.texts()).toContain("remembered:commit");
  await app.press("id:pending-staged");
  expect(app.texts()).toContain("focus:src/staged.ts:true");
  expect(app.texts()).toContain("scope:working");
  await app.press("id:deactivate");
  expect(app.texts()).toContain("focus:none:false");
  await app.press("id:choose-branch");
  await app.press("id:toggle-panel");
  await app.press("id:toggle-panel");
  expect(app.texts()).toContain("scope:branch");
  await app.press("id:external-stage");
  expect(app.texts()).toContain("scope:working");
  expect(app.texts()).toContain("remembered:branch");
});
