import { expectReactText } from "../helpers/react-text";
import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionSidebarFolderItemStates, sessionSidebarFolderItemUnit as unit } from "../../src/ui/session-sidebar-folder-item.states";
import interactions from "../../units/session-sidebar-folder-item/interactions.json";
import reactDark from "../../units/session-sidebar-folder-item/react.dark.layout.json";
import reactLight from "../../units/session-sidebar-folder-item/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string | null;
};

// The unit's steps use the part names of its React fixture. NSH draws this row with SessionFolderItem, which names them so.
const nshParts = [
  ["-toggle", "-header"],
  ["-title", "-name"],
  ["-tooltip", "-name-tooltip"],
  ["-new", "-new-session"],
  ["-rename", "-rename-start"],
] as const;
const selector = (id: string, part?: string) => {
  const full = `id:${id}${part ? `-${part}` : ""}`;
  const renamed = nshParts.find(([react]) => full.endsWith(react));
  return renamed ? `${full.slice(0, -renamed[0].length)}${renamed[1]}` : full;
};
const fullId = (state: string) => `${unit}-${state}`;

describe("SessionSidebarFolderItem", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's height and fill in every state, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of sessionSidebarFolderItemStates) {
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        if (!expected) throw new Error(`React did not capture ${id}`);
        expect(app.count(selector(id))).toBe(1);
        expectReactBox({ id, height: app.layout(selector(id))?.height, fill: app.viewStyle(selector(id))?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    const expected: ReferenceNode[] = reactLight.nodes;
    const labels = expected.flatMap((node) => node.text ? [node.text] : []);
    expect(labels).toContain("Folder");
    expect(labels).toContain("Child session");
    for (const label of labels) expectReactText(texts, label);
  });

  test("virtual folders show only the relevant hidden-session activity without mounting the descendants", async () => {
    const app = await openUnit(unit);
    const cases = [
      ["active", "Session active"],
      ["unread", "Unread updates"],
      ["failed", "Last turn failed"],
      ["permission", "Permission required"],
      ["form", "Pending question"],
    ] as const;
    for (const [state, label] of cases) {
      const root = selector(fullId(state));
      for (const [, candidate] of cases) {
        expect(app.count(`${root} >> label:${candidate}`)).toBe(candidate === label ? 1 : 0);
      }
      expect(app.count(selector(fullId(state), "session"))).toBe(0);
    }
    for (const state of ["child-finished", "expanded", "archived"]) {
      for (const [, label] of cases) expect(app.count(`${selector(fullId(state))} >> label:${label}`)).toBe(0);
      expect(app.count(selector(fullId(state), "session"))).toBe(0);
    }
  });

  test("clears the unread badge when the virtual folder expands and restores it on collapse", async () => {
    const id = fullId("unread");
    const app = await openUnit(unit, {}, { state: id });
    const indicator = `${selector(id)} >> label:Unread updates`;
    expect(app.count(indicator)).toBe(1);
    await app.press(selector(id, "toggle"));
    expect(app.count(indicator)).toBe(0);
    expect(app.count(selector(id, "session"))).toBe(0);
    expect(app.accessibility(selector(id, "toggle"))?.name).toBe("Collapse folder Folder");
    await app.press(selector(id, "toggle"));
    expect(app.count(indicator)).toBe(1);
    expect(probeCount(app, `${id}-toggle`)).toBe(2);
  });

  test("the same collapsed folder clears after the child finishes and only shows unread when the parent finishes", async () => {
    const id = fullId("active");
    const app = await openUnit(unit, {}, { state: id });
    const active = `${selector(id)} >> label:Session active`;
    const unread = `${selector(id)} >> label:Unread updates`;
    expect(app.count(active)).toBe(1);
    await app.press(selector(id, "advance"));
    expect(app.count(active)).toBe(0);
    expect(app.count(unread)).toBe(0);
    expect(app.count(selector(id, "session"))).toBe(0);
    await app.press(selector(id, "advance"));
    expect(app.count(active)).toBe(0);
    expect(app.count(unread)).toBe(1);
    expect(app.count(selector(id, "session"))).toBe(0);
  });

  test("a non-expandable row has no button or keyboard action", async () => {
    const id = fullId("nonexpandable");
    const app = await openUnit(unit, {}, { state: id });
    expect(app.count(selector(id, "toggle"))).toBe(1);
    expect(app.accessibility(selector(id, "toggle"))?.role).not.toBe("button");
    expect(app.count("role:button")).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, `${id}-toggle`)).toBe(0);
    expect(app.count(selector(id, "session"))).toBe(0);
  });

  test("shows translated empty text when the RTL frame is viewed in Arabic", async () => {
    const id = fullId("rtl");
    const app = await openUnit(unit, {}, { state: id });
    await app.waitFor(selector(id));
    expect(app.texts()).toContain("مجلد فارغ");
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, {}, { state: from });
      const row = selector(from, "toggle");
      const field = selector(from, "rename-input");
      const action = id.slice(unit.length + 1);
      if (from === fullId("base")) {
        expect(app.accessibility(row)).toMatchObject({ role: "button", name: "Expand folder Folder" });
        expect(app.count(selector(from, "session"))).toBe(0);
      }
      if (app.count(field)) {
        expect(app.accessibility(row)?.role).not.toBe("button");
        expect(app.accessibility(field)?.name).toBe("Folder name");
        for (const part of ["rename-save", "rename-cancel"]) {
          expect(app.accessibility(selector(from, part))?.role).toBe("button");
          expect(app.accessibility(selector(from, part))?.name ?? "").toBe("");
        }
      }
      for (const step of steps) {
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("type" in step && step.type) await app.type(selector(step.type), step.text);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
      }

      if (action.startsWith("open-by-")) {
        expect(probeCount(app, `${from}-toggle`)).toBe(1);
        expect(app.accessibility(row)).toMatchObject({ role: "button", name: "Collapse folder Folder" });
        expect(app.count(selector(from, "session"))).toBe(1);
        return;
      }
      expect(probeCount(app, `${from}-toggle`)).toBe(0);
      if (action === "actions-on-focus") {
        expect(app.viewStyle(selector(from, "new"))?.effectiveOpacity).toBe(1);
        for (const [part, name] of [["new", "New session in Folder"], ["rename", "Rename folder Folder"], ["delete", "Delete folder Folder"]]) {
          expect(app.accessibility(selector(from, part))).toMatchObject({ role: "button", name });
        }
      } else if (action === "title-tooltip") {
        expect(app.count(`${selector(from, "tooltip")} >> text:Folder`)).toBe(1);
      } else if (action === "create-session") {
        expect(probeCount(app, `${from}-new`)).toBe(1);
      } else if (action === "delete-folder" || action === "delete-archive") {
        if (action === "delete-archive") {
          expect(app.accessibility(selector(from, "delete"))).toMatchObject({ role: "button", name: "Delete archived sessions in folder Folder" });
          expect(app.count(selector(from, "rename"))).toBe(0);
          expect(app.count(selector(from, "new"))).toBe(0);
        }
        expect(probeCount(app, `${from}-delete`)).toBe(1);
      } else if (action === "local-rename") {
        expect(app.value(field)).toBe("Folder");
        expect(probeCount(app, `${from}-rename`)).toBe(0);
      } else if (action.startsWith("save-rename-")) {
        const name = action.endsWith("enter") ? "Release folder" : "Release notes";
        expect(probeCount(app, `${from}-rename`)).toBe(1);
        expect(probeCount(app, `${from}-rename:${name}`)).toBe(1);
        expect(probeCount(app, `${from}-save`)).toBe(1);
        expect(app.accessibility(row)?.name).toBe(`Expand folder ${name}`);
        expect(app.count(field)).toBe(0);
      } else if (action.startsWith("cancel-rename-")) {
        expect(probeCount(app, `${from}-cancel`)).toBe(1);
        expect(probeCount(app, `${from}-rename`)).toBe(0);
        expect(app.accessibility(row)?.name).toBe("Expand folder Folder");
        expect(app.count(field)).toBe(0);
      }
    });
  }
});
