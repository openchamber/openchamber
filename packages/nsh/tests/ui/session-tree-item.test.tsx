import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { CHILD, CHILD_DIRECTORY, PARENT, SESSION_TREE } from "../../src/ui/session-tree-item.states";
import reactDark from "../../units/session-tree-item/react.dark.layout.json";
import reactLight from "../../units/session-tree-item/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (name: string) => `id:${SESSION_TREE}-${name}`;
const open = (state: string) => openUnit(`${SESSION_TREE}-${state}`);

describe("SessionTreeItem", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the root row and its title match React, ${scheme}`, async () => {
      const app = await openUnit(SESSION_TREE, { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === SESSION_TREE);
      expect(expected).toBeDefined();
      const selector = `id:${SESSION_TREE}`;
      expectReactBox({ id: expected?.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: expected?.testID, height: expected?.bounds.height, fill: expected?.background });
      expect(react.nodes.some((node: { text: string | null }) => node.text === PARENT)).toBe(true);
      expect(app.texts()).toContain(PARENT);
    });
  }

  test("the expansion key opens listed children only and gives selection the child's ID and directory", async () => {
    const app = await openUnit(SESSION_TREE);
    expect(app.accessibility(id("expand"))?.role).toBe("button");
    expect(app.accessibility(id("expand"))?.expanded).toBe(false);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(app.accessibility(id("expand"))?.expanded).toBe(false);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(app.accessibility(id("expand"))?.expanded).toBe(true);
    expect(app.accessibility(id("ses_child-main"))?.label).toBe(CHILD);
    expect(app.texts()).not.toContain("Internal workflow agent");
    await app.press(id("ses_child-main"));
    expect(probeCount(app, `select:ses_child:${CHILD_DIRECTORY}`)).toBe(1);
    expect(probeCount(app, "selected:ses_child")).toBe(1);
    await app.press(id("expand"));
    expect(app.count(id("ses_child"))).toBe(0);
  });

  test("a flat occurrence may be expanded without mounting a duplicate child, and a filtered parent has no chevron", async () => {
    const flat = await open("flat");
    expect(flat.accessibility(id("expand"))?.expanded).toBe(true);
    expect(flat.count(id("ses_child"))).toBe(0);
    const filtered = await open("hidden-children");
    expect(filtered.count(id("expand"))).toBe(0);
    expect(filtered.count(id("ses_child"))).toBe(0);
  });

  test("Enter saves the trimmed title for this occurrence, Escape leaves the original title", async () => {
    const save = await open("editing");
    await save.clear(id("input"));
    await save.type(id("input"), "  Revised title  ");
    await save.keyboard.press("enter");
    expect(probeCount(save, "rename:ses_parent:Revised title")).toBe(1);
    expect(save.count(id("input"))).toBe(0);
    const cancel = await open("editing");
    await cancel.keyboard.press("escape");
    expect(probeCount(cancel, `rename:ses_parent:${PARENT}`)).toBe(0);
    expect(cancel.texts()).toContain(PARENT);
  });

  test("a confirmation uses all descendant IDs, including the hidden workflow agent", async () => {
    const app = await openUnit(SESSION_TREE);
    await app.press("label:Archive");
    expect(app.texts()).toContain("Archive session?");
    expect(probeCount(app, "remove:false:ses_parent:ses_child,ses_workflow")).toBe(0);
    await app.press("role:dialog >> role:button[Archive]");
    expect(probeCount(app, "remove:false:ses_parent:ses_child,ses_workflow")).toBe(1);
  });

  test("archive confirmation belongs to the pinned occurrence and stays closed when it is mounted again", async () => {
    const app = await open("duplicate");
    expect(app.count(id("pinned"))).toBe(1);
    await app.press(`${id("pinned")} >> label:Archive`);
    expect(app.texts()).toContain("Archive session?");
    await app.keyboard.press("mod+j");
    expect(app.count(id("pinned"))).toBe(0);
    expect(app.texts()).not.toContain("Archive session?");
    await app.keyboard.press("mod+j");
    expect(app.count(id("pinned"))).toBe(1);
    expect(app.texts()).not.toContain("Archive session?");
    expect(probeCount(app, "remove:false:ses_single:")).toBe(0);
  });
});
