import { expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";

const part = (name: string) => `id:skills-sidebar-default-${name}`;
const deletion = "skills-sidebar-default:delete:docs:/skills-fixture/default";

const askDelete = async (params: Record<string, string>) => {
  const app = await openUnit("skills-sidebar", {}, params);
  await app.rightClick(part("skill-docs-context"));
  await app.press(part("skill-docs-delete"));
  await app.waitFor(part("delete-dialog"));
  return app;
};

test("deleting a skill names the exact installation", async () => {
  const app = await askDelete({});
  await app.press(part("delete-confirm"));
  await app.waitUntil(() => probeCount(app, deletion) === 1);
  const location = { scope: "project", source: "opencode", installationId: "root:/skills-fixture/default/.opencode/skills" };
  expect(probeCount(app, `skills-sidebar-default:delete-at:${JSON.stringify(location)}`)).toBe(1);
});

for (const changes of ["gone", "replaced"]) {
  test(`a skill ${changes} while the question is open is not deleted`, async () => {
    const app = await askDelete({ changes });
    const inProject = () => app.count(`${part("project-Publishing")} >> ${part("skill-docs-select")}`);
    expect(inProject()).toBe(1);
    await app.keyboard.press("f8");
    await app.waitUntil(() => inProject() === 0);
    await app.press(part("delete-confirm"));
    await app.waitFor(part("delete-dialog"), { state: "gone" });
    expect(probeCount(app, deletion)).toBe(0);
  });
}

test("a skill's menu stays open while the list is read again", async () => {
  const app = await openUnit("skills-sidebar", {}, { changes: "reread" });
  await app.rightClick(part("skill-docs-context"));
  await app.waitFor(part("skill-docs-duplicate"));
  await app.keyboard.press("f8");
  await app.press(part("skill-docs-duplicate"));
  await app.waitUntil(() => probeCount(app, "skills-sidebar-default:select:docs-copy-3") === 1);
});
