import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { sessionFolderItemStates } from "../../src/ui/session-folder-item.states";
import reactDark from "../../units/session-folder-item/react.dark.layout.json";
import reactLight from "../../units/session-folder-item/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...sessionFolderItemStates];
const part = (state: string, name: string) => `id:session-folder-item-${state}-item-${name}`;
const probeOf = (state: string, name: string) => `session-folder-item-${state}:${name}`;

describe("SessionFolderItem", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-folder-item", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-folder-item");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the header names the folder and its session count, and toggles once per press", async () => {
    const app = await openUnit("session-folder-item");
    expect(app.texts()).toContain("• 3");
    expect(app.accessibility(part("collapsed", "header"))?.label).toBe(t("sessions.sidebar.folderItem.expandAria", { folderName: "Design reviews" }));
    expect(app.count(part("collapsed", "body"))).toBe(0);
    await app.press(part("collapsed", "header"));
    expect(probeCount(app, probeOf("collapsed", "toggle"))).toBe(1);
    expect(app.shows(part("collapsed", "body"))).toBe(true);
    expect(app.accessibility(part("collapsed", "header"))?.label).toBe(t("sessions.sidebar.folderItem.collapseAria", { folderName: "Design reviews" }));
  });

  test("lifting a finger held on the folder's name for its hint does not toggle the folder", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "ios", clock: {}, host: { params: { unit: "session-folder-item" } } });
    await app.dragAndHold(part("collapsed", "name"), { x: 0 }, { hold: 650 });
    expect(app.shows(part("collapsed", "name-tooltip"))).toBe(true);
    await app.drop();
    expect(probeCount(app, probeOf("collapsed", "toggle"))).toBe(0);
    await app.dragAndHold(part("collapsed", "name"), { x: 0 }, { hold: 100 });
    await app.drop();
    expect(probeCount(app, probeOf("collapsed", "toggle"))).toBe(1);
  });

  test("an expanded folder shows its sessions; an empty one says so", async () => {
    const app = await openUnit("session-folder-item");
    expect(app.texts()).toContain("Fix the header");
    expect(app.shows(part("empty", "empty"))).toBe(true);
    expect(app.texts()).toContain(t("sessions.sidebar.folderItem.emptyFolder"));
  });

  test("the actions are labeled with the folder and each runs once", async () => {
    const app = await openUnit("session-folder-item");
    expect(app.accessibility(part("actions", "new-session"))?.label).toBe(t("sessions.sidebar.folderItem.newSessionAria", { folderName: "Releases" }));
    await app.press(part("actions", "new-session"));
    expect(probeCount(app, probeOf("actions", "new-session"))).toBe(1);
    await app.press(part("actions", "delete"));
    expect(probeCount(app, probeOf("actions", "delete"))).toBe(1);
    expect(probeCount(app, probeOf("actions", "toggle"))).toBe(0);
  });

  test("hidden actions take a press without a hover first and leave the folder as it was", async () => {
    const app = await openUnit("session-folder-item");
    expect(app.viewStyle(part("collapsed", "delete"))?.effectiveOpacity).toBe(0);
    await app.press(part("collapsed", "new-session"));
    expect(probeCount(app, probeOf("collapsed", "new-session"))).toBe(1);
    await app.press(part("collapsed", "delete"));
    expect(probeCount(app, probeOf("collapsed", "delete"))).toBe(1);
    await app.press(part("collapsed", "rename-start"));
    expect(app.shows(part("collapsed", "rename-input"))).toBe(true);
    expect(probeCount(app, probeOf("collapsed", "toggle"))).toBe(0);
  });

  test("an archived bucket only deletes its archived sessions and cannot be expanded", async () => {
    const app = await openUnit("session-folder-item");
    expect(app.count(part("archived", "rename-start"))).toBe(0);
    expect(app.count(part("archived", "new-session"))).toBe(0);
    expect(app.accessibility(part("archived", "delete"))?.label).toBe(t("sessions.sidebar.folderItem.deleteArchivedInFolderAria", { folderName: "Archived" }));
    expect(app.accessibility(part("archived", "header"))?.role).not.toBe("button");
    await expect(app.press(part("archived", "header"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(probeCount(app, probeOf("archived", "toggle"))).toBe(0);
  });

  test("renaming in place submits the trimmed new name once", async () => {
    const app = await openUnit("session-folder-item");
    await app.press(part("actions", "rename-start"));
    expect(app.shows(part("actions", "rename-input"))).toBe(true);
    await app.clear(part("actions", "rename-input"));
    await app.type(part("actions", "rename-input"), "  Shipped  ");
    await app.press(part("actions", "rename-save"));
    expect(probeCount(app, probeOf("actions", "rename:Shipped"))).toBe(1);
    expect(app.count(part("actions", "rename-input"))).toBe(0);
  });

  test("a folder that gets another session shows it and keeps a half-typed name", async () => {
    const app = await openUnit("session-folder-item", {}, { updating: "true" });
    await app.press("id:update");
    expect(app.texts()).toContain("• 2");
    await app.press("id:updating-rename-start");
    await app.clear("id:updating-rename-input");
    await app.type("id:updating-rename-input", "Shipped");
    await app.press("id:update");
    expect(app.shows("id:updating-rename-input")).toBe(true);
    await app.press("id:updating-rename-save");
    expect(probeCount(app, "updating:rename:Shipped")).toBe(1);
    expect(app.texts()).toContain("• 3");
  });

  test("Escape cancels a rename the host started", async () => {
    const app = await openUnit("session-folder-item");
    expect(app.shows(part("renaming", "rename-input"))).toBe(true);
    await app.keyboard.press("escape");
    expect(probeCount(app, probeOf("renaming", "rename-cancel"))).toBe(1);
  });

  test("a deeper folder starts further in", async () => {
    const app = await openUnit("session-folder-item");
    const shallow = app.layout(part("collapsed", "name"));
    const deep = app.layout(part("nested", "name"));
    expect((deep?.x ?? 0) > (shallow?.x ?? 0)).toBe(true);
  });
});
