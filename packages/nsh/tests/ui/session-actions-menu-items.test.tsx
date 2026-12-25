import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { SESSION_ACTIONS_STATE_PARAM } from "../../src/ui/session-actions-menu-items.states";
import reactDark from "../../units/session-actions-menu-items/react.dark.layout.json";
import reactLight from "../../units/session-actions-menu-items/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "session-actions-menu-items";
const BASE = "session-actions-menu-items-base";

const openState = (state: string) => openUnit(UNIT, {}, { [SESSION_ACTIONS_STATE_PARAM]: state });

describe("SessionActionsMenuItems", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default state's menu items are drawn where React draws them, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const part of ["rename", "work", "move-session", "export-markdown", "copy-id", "archive", "delete"]) {
        const id = `${BASE}-${part}`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("each action runs its handler once", async () => {
    for (const [part, probeName] of [["rename", "rename"], ["export-markdown", "export"], ["move-session", "move"], ["archive", "archive"], ["delete", "delete"], ["work", "work"], ["open-side-panel", "side-panel"]] as const) {
      const app = await openState(BASE);
      await app.press(`id:${BASE}-${part}`);
      expect({ part, count: probeCount(app, `${BASE}:${probeName}`) }).toEqual({ part, count: 1 });
    }
  });

  test("an archived session offers restore and no archive or work", async () => {
    const app = await openState("session-actions-menu-items-archived");
    expect(app.count("id:session-actions-menu-items-archived-archive")).toBe(0);
    expect(app.count("id:session-actions-menu-items-archived-work")).toBe(0);
    await app.press("id:session-actions-menu-items-archived-restore");
    expect(probeCount(app, "session-actions-menu-items-archived:restore")).toBe(1);
  });

  test("a subtask cannot lead or move to another project", async () => {
    const app = await openState("session-actions-menu-items-subtask");
    expect(app.count("id:session-actions-menu-items-subtask-lead")).toBe(0);
    expect(app.count("id:session-actions-menu-items-subtask-move-session")).toBe(0);
  });

  test("a lead session offers to become ordinary; an ordinary one to become a lead", async () => {
    const lead = await openState("session-actions-menu-items-lead");
    expect(lead.texts()).toContain("Make it an ordinary session");
    await lead.press("id:session-actions-menu-items-lead-lead");
    expect(probeCount(lead, "session-actions-menu-items-lead:lead:false")).toBe(1);
    const base = await openState(BASE);
    expect(base.texts()).toContain("Make this session a lead");
  });

  test("an operator child can be taken over and cannot lead", async () => {
    const app = await openState("session-actions-menu-items-operator-child");
    expect(app.count("id:session-actions-menu-items-operator-child-lead")).toBe(0);
    await app.press("id:session-actions-menu-items-operator-child-take-over");
    expect(probeCount(app, "session-actions-menu-items-operator-child:take-over")).toBe(1);
  });

  test("a session in work offers mark done", async () => {
    const app = await openState("session-actions-menu-items-in-work");
    expect(app.texts()).toContain("Mark done");
  });

  for (const [result, shown, hidden] of [
    ["written", "Session ID copied", "Failed to copy session ID"],
    ["failed", "Failed to copy session ID", "Session ID copied"],
  ] as const) {
    test(`copying the session ID shows "${shown}" when the clipboard answers ${result}`, async () => {
      const copied: string[] = [];
      const app = await openUnit(UNIT, {
        modules: { nsh: { "Clipboard.writeText": (text: string) => { copied.push(text); return result; } } },
      }, { [SESSION_ACTIONS_STATE_PARAM]: BASE });
      await app.press(`id:${BASE}-copy-id`);
      await app.waitUntil(() => app.texts().includes(shown));
      expect(app.texts()).not.toContain(hidden);
      expect(copied).toEqual(["ses_menu_base"]);
    });
  }
});
