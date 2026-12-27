import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/project-general-tab/react.dark.layout.json";
import reactLight from "../../units/project-general-tab/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const P = "project-general-tab";
const READY = `${P}-ready`;

describe("ProjectGeneralTab", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(P, { colorScheme: scheme });
      for (const node of react.nodes) {
        if (!node.testID || !node.testID.startsWith(`${P}-`)) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(P);
    expectReactTexts(app, reactLight.nodes);
  });

  test("the team file says whether it exists, is invalid, and whether it is trusted", async () => {
    const app = await openUnit(P);
    const texts = app.texts();
    expect(texts).toContain(t("settings.projects.team.description.ok", { path: ".openchamber/project.json" }));
    expect(texts).toContain(t("settings.projects.team.description.missing", { path: ".openchamber/project.json" }));
    expect(texts).toContain(t("settings.projects.shared.invalid", { path: ".openchamber/project.json", reason: "Unexpected token } in JSON at position 42" }));
    expect(texts).toContain(t("settings.projects.team.trust.allowed"));
    expect(texts).toContain(t("settings.projects.team.trust.waiting"));
    expect(app.count(`id:${P}-missing-trust`)).toBe(0);
  });

  test("revoking trust resets it once and reloads", async () => {
    const app = await openUnit(P);
    await app.press(`id:${READY}-trust-revoke`);
    await app.waitUntil(() => probeCount(app, `${READY}:untrust`) === 1);
    await app.waitUntil(() => probeCount(app, `${READY}:reload`) === 1);
  });

  test("reviewing trust asks once", async () => {
    const app = await openUnit(P);
    await app.press(`id:${P}-waiting-trust-trust-review`);
    await app.waitUntil(() => probeCount(app, `${P}-waiting-trust:trust`) === 1);
  });

  test("the notes checkbox saves the opposite value", async () => {
    const app = await openUnit(P);
    await app.press(`id:${READY}-notes-todos-repository`);
    await app.waitUntil(() => probeCount(app, `${READY}:notesTodos:false`) === 1);
  });

  test("an invalid team file disables the plans folder", async () => {
    const app = await openUnit(P);
    const field = `label:${t("settings.projects.shared.plansDirAria")}`;
    expect(app.enabled(`id:${P}-invalid-plans-dir >> ${field}`)).toBe(false);
    expect(app.enabled(`id:${READY}-plans-dir >> ${field}`)).toBe(true);
  });

  test("while the setup loads there are no notes and no chat defaults without a project", async () => {
    const app = await openUnit(P);
    expect(app.count(`id:${P}-loading-notes-todos`)).toBe(0);
    expect(app.count(`id:${P}-loading-chat-defaults`)).toBe(0);
    expect(app.count(`id:${READY}-chat-defaults`)).toBe(1);
  });
});

test("Escape in the plans folder saves what is typed once", async () => {
  const app = await openUnit("project-general-tab");
  const field = "id:project-general-tab-ready-plans-dir";
  await app.clear(field);
  await app.type(field, "docs/next");
  await app.keyboard.press("escape");
  await app.waitUntil(() => probeCount(app, "project-general-tab-ready:plansDir:docs/next") > 0);
  await app.keyboard.press("tab");
  expect(probeCount(app, "project-general-tab-ready:plansDir:docs/next")).toBe(1);
});

test("Enter in the plans folder saves it once", async () => {
  const app = await openUnit("project-general-tab");
  const field = "id:project-general-tab-ready-plans-dir";
  await app.clear(field);
  await app.type(field, "docs/next");
  await app.keyboard.press("enter");
  await app.waitUntil(() => probeCount(app, "project-general-tab-ready:plansDir:docs/next") > 0);
  expect(probeCount(app, "project-general-tab-ready:plansDir:docs/next")).toBe(1);
});
