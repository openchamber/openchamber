import { expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";

const part = (name: string) => `id:catalog-add-${name}`;

test("a subpath keeps its spaces through the duplicate check, the scan and the save", async () => {
  const app = await openUnit("add-catalog-dialog", {}, { state: "catalog-add", found: "one" });
  await app.type(part("source"), "https://github.com/acme/skills.git");
  await app.type(part("subpath"), "skills");
  await app.waitFor(part("duplicate"));
  await app.clear(part("subpath"));
  await app.type(part("subpath"), " skills ");
  await app.waitFor(part("duplicate"), { state: "gone" });
  await app.press(part("scan"));
  await app.waitUntil(() => app.enabled(part("add")));
  const entry = '["https://github.com/acme/skills.git"," skills "]';
  expect(probeCount(app, `catalog-add-scanned:${entry}`)).toBe(1);
  await app.press(part("add"));
  const saved = `catalog-add-saved:[["https://github.com/acme/skills.git","skills"],["openchamber/docs-skills",null],${entry}]`;
  await app.waitUntil(() => probeCount(app, saved) === 1);
});

test("a catalog on another computer offers that computer's sign-ins", async () => {
  const app = await openUnit("add-catalog-dialog", {}, { state: "catalog-add", remote: "true" });
  await app.press(part("identity"));
  await app.waitFor("text:Workshop key");
  expect(probeCount(app, "catalog-add-load-identities")).toBe(0);
  const own = await openUnit("add-catalog-dialog", {}, { state: "catalog-add" });
  expect(probeCount(own, "catalog-add-load-identities")).toBe(1);
});
