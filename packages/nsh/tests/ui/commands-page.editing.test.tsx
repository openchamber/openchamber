import { expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";

const TEMPLATE = "id:commands-page-base-template";

test("an edit queued behind a running save is written to its own command after another one opens", async () => {
  const app = await openUnit("commands-page", {}, { write: "slow" });
  const write = (template: string) => `write:review:true:Review the staged changes before a commit:${template}`;
  for (const template of ["First edit", "Second edit"]) {
    await app.clear(TEMPLATE);
    await app.type(TEMPLATE, template);
    await app.keyboard.press("tab");
  }
  expect(probeCount(app, write("First edit"))).toBe(1);
  expect(probeCount(app, write("Second edit"))).toBe(0);
  await app.press("id:commands-page-show-legacy");
  await app.press("id:commands-page-finish");
  await app.waitUntil(() => probeCount(app, write("Second edit")) === 1);
  expect(probeCount(app, "updateCommand:legacy-review")).toBe(0);
  expect(app.value(TEMPLATE)).toBe("Review $ARGUMENTS");
});

test("edits of two commands behind one running save are both written", async () => {
  const app = await openUnit("commands-page", {}, { write: "slow" });
  const edit = async (template: string) => {
    await app.clear(TEMPLATE);
    await app.type(TEMPLATE, template);
    await app.keyboard.press("tab");
  };
  await edit("First edit");
  await edit("Second edit");
  await app.press("id:commands-page-show-legacy");
  await edit("Legacy edit");
  await app.press("id:commands-page-finish");
  await app.waitUntil(() => probeCount(app, "updateCommand:review") === 2);
  expect(probeCount(app, "updateCommand:legacy-review")).toBe(0);
  await app.press("id:commands-page-finish");
  await app.waitUntil(() => probeCount(app, "updateCommand:legacy-review") === 1);
});

for (const [field, written] of [["template", "Review the staged changes before a commit:Quick"], ["description", "Quick:Review the staged diff with $ARGUMENTS in mind."]] as const) {
  test(`a ${field} edit is saved when leaving it opens another command`, async () => {
    const app = await openUnit("commands-page", {}, { controls: "1" });
    await app.clear(`id:commands-page-base-${field}`);
    await app.type(`id:commands-page-base-${field}`, "Quick");
    await app.type("id:commands-page-focus-legacy", "x");
    await app.waitUntil(() => probeCount(app, `write:review:true:${written}`) === 1);
    expect(probeCount(app, "updateCommand:review")).toBe(1);
    expect(probeCount(app, "updateCommand:legacy-review")).toBe(0);
  });
}
