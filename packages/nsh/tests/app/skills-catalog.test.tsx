import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const SEARCH = "id:page-search";
const NAME = "role:dialog >> label:Catalog name";

const openCatalog = async () => {
  const app = await open("./skills-catalog-app.tsx", { platform: "linux", width: 1280, height: 900 });
  await app.waitFor("id:page-install-custom:first:fresh-skill");
  return app;
};
const lateAnswer = async (app: App) => {
  await app.setViewport(1280, 901);
  await app.waitUntil(() => app.texts().includes("1 skills"));
};
const failedAnswer = async (app: App) => {
  await app.setViewport(1280, 902);
  await app.waitUntil(() => app.texts().includes("Source failed"));
};

// A key goes to the field that holds the focus, so typing on shows that the focus stayed there.
test("the name typed in Add skills catalog and its focus survive a late and a failed source answer", async () => {
  const app = await openCatalog();
  await app.press("id:page-add");
  await app.type(NAME, "My words");
  await lateAnswer(app);
  await app.keyboard.press("a");
  expect(app.value(NAME)).toBe("My wordsa");
  await failedAnswer(app);
  await app.keyboard.press("b");
  expect(app.value(NAME)).toBe("My wordsab");
});

test("Scan shows that it runs and keeps the typed name and repository", async () => {
  const app = await openCatalog();
  await app.press("id:page-add");
  await app.type(NAME, "My words");
  await app.type("role:dialog >> label:Repository", "example/new");
  await app.press("role:dialog >> text:Scan");
  await app.waitFor("role:dialog >> text:Scanning...");
  expect(app.value(NAME)).toBe("My words");
  expect(app.value("role:dialog >> label:Repository")).toBe("example/new");
});

test("the catalog search keeps its text and focus while sources load and fail", async () => {
  const app = await openCatalog();
  await app.type(SEARCH, "late-ski");
  await lateAnswer(app);
  await app.waitFor("id:page-install-second:late-skill");
  await app.keyboard.press("l");
  expect(app.value(SEARCH)).toBe("late-skil");
  await failedAnswer(app);
  await app.keyboard.press("l");
  expect(app.value(SEARCH)).toBe("late-skill");
});

for (const [name, opener] of [
  ["Install", "id:page-install-custom:first:fresh-skill"],
  ["Delete", "id:page-delete-custom:first:old-skill"],
  ["Remove catalog", "id:page-remove"],
] as const) {
  test(`Cancel in the ${name} dialog keeps the focus while sources load and fail`, async () => {
    const app = await openCatalog();
    await app.press(opener);
    await app.waitFor("role:dialog >> text:Cancel");
    await app.keyboard.press("tab");
    await lateAnswer(app);
    await failedAnswer(app);
    expect(app.count("role:dialog")).toBe(1);
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.count("role:dialog") === 0);
  });
}
