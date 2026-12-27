import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";

import { permissionDockStates } from "../../src/ui/permission-dock.states";
import reactDark from "../../units/permission-dock/react.dark.layout.json";
import reactLight from "../../units/permission-dock/react.light.layout.json";
import { PROBE_KEY } from "../../harness/probe";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...permissionDockStates];
const several = "permission-dock-several";

describe("PermissionDock", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("permission-dock", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("a hidden dock draws nothing", async () => {
    const app = await openUnit("permission-dock");
    expect(app.count("id:permission-dock-hidden")).toBe(0);
  });

  test("a finger held on a step shows its hint and does not select the step", async () => {
    const app = await openUnit("permission-dock", { platform: "ios", clock: {} }, { roomAbove: "480" });
    const step = `id:${several}-step-2`;
    const hint = `text:${app.accessibility(step)?.name}`;
    await app.dragAndHold(step, { x: 0 }, { hold: 650 });
    expect(app.shows(hint)).toBe(true);
    await app.drop();
    await app.clock?.runFor(100);
    expect(app.accessibility(step)?.selected ?? false).toBe(false);
    await app.press(step);
    expect(app.accessibility(step)?.selected).toBe(true);
  });

  const openWithRoomAbove = () => openUnit("permission-dock", {}, { roomAbove: "480" });

  for (const { width, toggle, step, title, meta, micro } of [
    { width: 1024, toggle: 36, step: 36, title: 23, meta: 23, micro: 23 },
    { width: 1025, toggle: 20, step: 16, title: 20, meta: 18, micro: 17 },
  ]) {
    test(`touch at ${width} px has React's line and button heights`, async () => {
      const app = await openUnit("permission-dock", { platform: "ios", width, height: 900 }, { roomAbove: "480" });
      expect({
        toggle: app.layout(`id:${several}-toggle`)?.height,
        step: app.layout(`id:${several}-step-0`)?.height,
        title: app.layout(`id:${several}-title`)?.height,
        meta: app.layout(`id:${several}-content-summary`)?.height,
        micro: app.layout(`id:${several}-progress`)?.height,
      }).toEqual({ toggle, step, title, meta, micro });
    });
  }

  test("several requests show their progress and a step per request that selects it", async () => {
    const app = await openWithRoomAbove();
    expect(app.accessibility(`id:${several}-progress`)?.name).toBe("1 of 3");
    expect(app.accessibility(`id:${several}-step-0`)?.selected).toBe(true);
    await app.press(`id:${several}-step-2`);
    expect(app.accessibility(`id:${several}-step-2`)?.selected).toBe(true);
    expect(app.accessibility(`id:${several}-progress`)?.name).toBe("3 of 3");
    expect(app.count("id:permission-dock-single-steps")).toBe(0);
  });

  test("the header collapses the dock to its title and expands it again", async () => {
    const app = await openWithRoomAbove();
    const single = "permission-dock-single";
    expect(app.accessibility(`id:${single}-toggle`)?.expanded).toBe(true);
    expect(app.shows(`id:${single}-body`)).toBe(true);
    await app.press(`id:${single}-toggle`);
    expect(app.accessibility(`id:${single}-toggle`)?.expanded).toBe(false);
    expect(app.count(`id:${single}-body`)).toBe(0);
    await app.press(`id:${single}-toggle`);
    expect(app.shows(`id:${single}-body`)).toBe(true);
  });
});

const dock = "permission-dock-single";
const request = "per_single_shell";
const REASON = "Use a branch";

const openDock = () => openUnit("permission-dock", {}, { roomAbove: "480" });

describe("a reason for refusing a permission", () => {
  test("opens from the note button, which it replaces, and goes out trimmed with Deny", async () => {
    const app = await openDock();
    expect(app.count(`id:${dock}-actions-note-field`)).toBe(0);
    await app.press(`id:${dock}-actions-add-note`);
    expect(app.count(`id:${dock}-actions-add-note`)).toBe(0);
    await app.type(`id:${dock}-actions-note-field`, ` ${REASON} `);
    await app.press(`id:${dock}-actions-deny`);
    expect(probeCount(app, `${dock}:respond:${request}:reject:${REASON}`)).toBe(1);
    expect(app.value(`id:${dock}-actions-note-field`)).toBe("");
  });

  test("Enter in the field answers nothing and Escape empties it but leaves it open", async () => {
    const app = await openDock();
    await app.press(`id:${dock}-actions-add-note`);
    await app.type(`id:${dock}-actions-note-field`, REASON);
    await app.keyboard.press("enter");
    expect(app.value(`id:${dock}-actions-note-field`)).toBe(REASON);
    expect(probeCount(app, `${dock}:respond:${request}:reject:${REASON}`)).toBe(0);
    await app.keyboard.press("escape");
    expect(app.value(`id:${dock}-actions-note-field`)).toBe("");
    expect(app.count(`id:${dock}-actions-note-field`)).toBe(1);
  });

  test("stays in the field when the reply fails, so Deny can be pressed again", async () => {
    const app = await openUnit("permission-dock", {}, { roomAbove: "480", failReplies: "1" });
    await app.press(`id:${dock}-actions-add-note`);
    await app.type(`id:${dock}-actions-note-field`, REASON);
    await app.press(`id:${dock}-actions-deny`);
    expect(app.value(`id:${dock}-actions-note-field`)).toBe(REASON);
    await app.press(`id:${dock}-actions-deny`);
    expect(probeCount(app, `${dock}:respond:${request}:reject:${REASON}`)).toBe(2);
  });

  test("stays here when the request is allowed", async () => {
    const app = await openDock();
    await app.press(`id:${dock}-actions-add-note`);
    await app.type(`id:${dock}-actions-note-field`, REASON);
    await app.press(`id:${dock}-actions-once`);
    expect(probeCount(app, `${dock}:respond:${request}:once`)).toBe(1);
  });

  test("survives collapsing the dock and does not follow to another request", async () => {
    const app = await openDock();
    await app.press(`id:${several}-actions-add-note`);
    await app.type(`id:${several}-actions-note-field`, REASON);
    await app.press(`id:${several}-toggle`);
    await app.press(`id:${several}-toggle`);
    expect(app.value(`id:${several}-actions-note-field`)).toBe(REASON);
    await app.press(`id:${several}-step-1`);
    expect(app.count(`id:${several}-actions-note-field`)).toBe(0);
    expect(app.count(`id:${several}-actions-add-note`)).toBe(1);
  });
});

test("the keys answer the main chat's request unless the side chat has the focus", async () => {
  const app = await open("./permission-columns-app.tsx", { platform: "macos", width: 1280, height: 1600 });
  const answers = () => (app.storage()[PROBE_KEY] ?? "").split("\n").filter((line) => /^(main|side):/.test(line));
  await app.keyboard.press("alt+enter");
  expect(answers()).toEqual(["main:once"]);
  await app.type("id:side-field", "a");
  await app.keyboard.press("alt+enter");
  expect(answers()).toEqual(["main:once", "side:once"]);
});
