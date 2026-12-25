import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test, open } from "nsh/test";

import { ROW_ACTIONS_WIDTH } from "../../src/ui/mobile-session-swipe";
import { mobileSessionSwipeStates, mobileSwipeClipboardId, mobileSwipeRejectedClipboardId } from "../../src/ui/mobile-session-swipe.states";
import interactions from "../../units/mobile-session-swipe/interactions.json";
import reactDark from "../../units/mobile-session-swipe/react.dark.layout.json";
import reactLight from "../../units/mobile-session-swipe/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "mobile-session-swipe";
const reveal = "mobile-session-swipe-revealed";
const copyFailed = "mobile-session-swipe-copy-failed";

describe("MobileSwipeActionsRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-session-swipe", { colorScheme: scheme });
      for (const id of mobileSessionSwipeStates.flatMap((state) => [state.id, `${state.id}-title`])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React did not render ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("mobile-session-swipe");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the visible buttons have the React names and the base set occupies four slots", async () => {
    const app = await openUnit(unit);
    expect(ROW_ACTIONS_WIDTH).toBe(192);
    const expected = [
      [reveal, "archive", "Archive Chat"],
      [reveal, "delete", "Delete Chat"],
      [reveal, "rename", "Rename Chat"],
      [reveal, "copy", "Copy session ID"],
      [`${unit}-confirming`, "confirm-delete", "Confirm deleting Chat"],
      [`${unit}-track-and-pin`, "pin", "Pin session"],
      [`${unit}-track-and-pin`, "work", "Track as in work"],
      [`${unit}-pinned`, "pin", "Unpin session"],
      [`${unit}-in-work`, "work", "Mark done"],
    ];
    for (const [id, action, label] of expected) {
      expect(app.accessibility(`id:${id}-${action}`)).toMatchObject({ role: "button", name: label, disabled: false });
    }
    for (const action of ["archive", "delete", "rename", "copy"]) {
      expect(app.layout(`id:${reveal}-${action}`)?.width).toBe(48);
    }
    expect(app.count(`id:${reveal}-pin`)).toBe(0);
    expect(app.count(`id:${reveal}-work`)).toBe(0);
  });

  const callbacks = {
    "archive-pressed": ["archive", "reveal:false"],
    "rename-pressed": ["rename", "reveal:false"],
    "delete-armed": ["delete"],
    "delete-confirmed": ["delete", "confirm-delete", "reveal:false"],
    "pin-pressed": ["pin", "reveal:false"],
    "unpin-pressed": ["pin", "reveal:false"],
    "track-pressed": ["work", "reveal:false"],
    "mark-done-pressed": ["work", "reveal:false"],
    "copy-succeeded": ["reveal:false"],
    "copy-denied": [`copy:${mobileSwipeRejectedClipboardId}`],
  };

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(from);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      const expected = Object.entries(callbacks).find(([name]) => `${unit}-${name}` === id)?.[1];
      if (!expected) throw new Error(`Missing callback expectations for ${id}`);
      for (const callback of expected) expect(probeCount(app, `${from}:${callback}`)).toBe(1);
      const closed = expected.includes("reveal:false");
      expect(probeCount(app, `${from}:reveal:false`)).toBe(closed ? 1 : 0);
      expect(app.count(`id:${from}-copy`)).toBe(closed ? 0 : 1);
      if (id.endsWith("delete-armed")) {
        expect(probeCount(app, `${from}:confirm-delete`)).toBe(0);
        expect(app.accessibility(`id:${from}-confirm-delete`)).toMatchObject({ role: "button", name: "Confirm deleting Chat", disabled: false });
      }
      if (id.endsWith("copy-succeeded")) {
        expect(app.clipboard()).toBe(mobileSwipeClipboardId);
        expect(app.texts()).toContain("Session ID copied");
      }
      if (from === copyFailed) expect(app.texts()).toContain("Failed to copy session ID");
    });
  }

  test("covered actions and unavailable rows accept no press and stay out of the tab order", async () => {
    const app = await openUnit(unit);
    const closed = `${unit}-base`;
    const unavailable = `${unit}-unavailable`;
    await expect(app.press(`id:${closed}-archive`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(app.count(`id:${unavailable}-archive`)).toBe(0);
    expect(probeCount(app, `${closed}:archive`)).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, `${reveal}:archive`)).toBe(1);
    expect(probeCount(app, `${closed}:archive`)).toBe(0);
  });

  test("a single horizontal touch snaps at half width and mirrors in RTL", async () => {
    const app = await openUnit(unit, { platform: "ios" });
    if (!headless(app)) return;
    const swipe = (id: string, x: number, y: number, end: "up" | "cancel" = "up") =>
      app.touch([{ id: 1, actions: [
        { type: "down", target: `id:${id}`, position: { x: 195, y: 22 } },
        { type: "move", position: { x: 195 + x, y: 22 + y } },
        { type: end },
      ] }]);
    const ltr = `${unit}-base`;
    const rtl = `${unit}-rtl`;
    await swipe(ltr, 7, 0);
    await swipe(ltr, 90, 100);
    await swipe(ltr, 96, 0);
    await swipe(ltr, -130, 0);
    expect(probeCount(app, `${ltr}:reveal:true`)).toBe(0);
    await swipe(ltr, 130, 0);
    await app.waitFor(`id:${ltr}-copy`);
    expect(probeCount(app, `${ltr}:reveal:true`)).toBe(1);
    await swipe(ltr, -130, 0, "cancel");
    expect(probeCount(app, `${ltr}:reveal:false`)).toBe(1);
    await swipe(rtl, -130, 0);
    await app.waitFor(`id:${rtl}-copy`);
    expect(probeCount(app, `${rtl}:reveal:true`)).toBe(1);
    await swipe(`${unit}-unavailable`, 130, 0);
    expect(probeCount(app, `${unit}-unavailable:reveal:true`)).toBe(0);
  });

  test("the narrow row still exposes the full session title in the action name", async () => {
    const alias = `${unit}-narrow`;
    const app = await openUnit(alias);
    await app.waitFor(`id:${alias}-rename`);
    expect(app.accessibility(`id:${alias}-rename`)?.name).toBe("Rename Investigating a recurring session restoration problem across multiple workspaces");
    expect(app.layout(`id:${alias}-title`)?.height).toBe(20);
  });

  test("the revealed RTL row has Arabic action names and its action strip on the right", async () => {
    const alias = `${unit}-rtl-revealed`;
    const app = await openUnit(alias);
    await app.waitFor(`id:${alias}-archive`);
    const row = app.layout(`id:${alias}`);
    const archive = app.layout(`id:${alias}-archive`);
    if (!row || !archive) throw new Error("RTL actions are not laid out");
    expect(archive.x).toBeGreaterThan(row.x + row.width / 2);
    const name = app.accessibility(`id:${alias}-archive`)?.name;
    expect(name).toContain("جلسة مرجعية");
    expect(name).not.toContain("Archive");
  });
});

test("a row builds its actions when it is first revealed, and its second line once", async () => {
  const app = await open("./row-builds-app.tsx", { platform: "macos", width: 400, height: 200 });
  await app.press("id:count");
  expect(app.texts()).toContain("actions 0 second 1");
  await app.press("id:reveal");
  expect(app.count("id:action")).toBe(1);
  await app.press("id:reveal");
  await app.press("id:reveal");
  await app.press("id:count");
  expect(app.texts()).toContain("actions 1 second 1");
});
