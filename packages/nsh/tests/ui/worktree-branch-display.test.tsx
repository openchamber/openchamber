import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { worktreeBranchDisplayStates } from "../../src/ui/worktree-branch-display.states";
import interactions from "../../units/worktree-branch-display/interactions.json";
import reactDark from "../../units/worktree-branch-display/react.dark.layout.json";
import reactLight from "../../units/worktree-branch-display/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "worktree-branch-display";
const row = (state: string) => `id:${unit}-${state}`;
const rename = "إعادة تسمية الفرع";
const save = "حفظ اسم الفرع";
const cancel = "إلغاء إعادة تسمية الفرع";
const saving = "جارٍ حفظ اسم الفرع";
const input = "اسم الفرع";

function canvasBytes(fill: string | null) {
  if (!fill) return null;
  const alpha = fill.length === 9 ? Number.parseInt(fill.slice(7), 16) : 255;
  return [...[1, 3, 5].map((at) => Math.round(Number.parseInt(fill.slice(at, at + 2), 16) * alpha / 255)), alpha];
}

async function openDisplay(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme, clock: {} });
  await app.waitFor(`${row("invalid")}-input`);
  return app;
}

describe("WorktreeBranchDisplay", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openDisplay(scheme);
      for (const { id } of worktreeBranchDisplayStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({
          id,
          height: app.layout(`id:${id}`)?.height,
          fill: canvasBytes(app.viewStyle(`id:${id}`)?.backgroundColor ?? null),
        }, {
          id, height: expected.bounds.height, fill: canvasBytes(expected.background),
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openDisplay();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("exposes the translated names and roles of the editor controls", async () => {
    const app = await openDisplay();
    expect(app.accessibility(`${row("base")}-edit`)).toMatchObject({ role: "button", name: rename, disabled: false });
    expect(app.accessibility(`${row("editing")}-input`)).toMatchObject({ role: "textbox", name: input });
    expect(app.accessibility(`${row("editing")}-save`)).toMatchObject({ role: "button", name: save, disabled: false });
    expect(app.accessibility(`${row("editing")}-cancel`)).toMatchObject({ role: "button", name: cancel, disabled: false });
    for (const state of ["locked", "hidden", "detached"]) expect(app.shows(`${row(state)}-edit`)).toBe(false);
  });

  test("cannot press save when the draft is invalid", async () => {
    const app = await openDisplay();
    const button = `${row("invalid")}-save`;
    expect(app.accessibility(button)).toMatchObject({ role: "button", name: save, disabled: true });
    await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.value(`${row("invalid")}-input`)).toBe("@");
    expect(probeCount(app, `${unit}-invalid:rename`)).toBe(0);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openDisplay();
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      switch (id) {
        case "rename-tooltip":
          expect(app.texts()).toContain(rename);
          break;
        case "save-tooltip":
          expect(app.texts()).toContain(save);
          break;
        case "cancel-tooltip":
          expect(app.texts()).toContain(cancel);
          break;
        case "edit-branch":
          expect(app.shows(`id:${from}-edit`)).toBe(false);
          expect(app.value(`id:${from}-input`)).toBe("feature/quotes");
          break;
        case "empty-draft":
          expect(app.value(`id:${from}-input`)).toBe("");
          expect(app.enabled(`id:${from}-save`)).toBe(false);
          break;
        case "save-rename":
        case "submit-rename": {
          const next = id === "save-rename" ? "feature/quotes-new" : "feature/quotes-updated";
          await app.waitUntil(() => probeCount(app, `${from}:feature/quotes:${next}`) === 1);
          expect(probeCount(app, `${from}:rename`)).toBe(1);
          expect(app.texts()).toContain(next);
          return;
        }
        case "saving-rename":
          expect(app.accessibility(`id:${from}-save`)).toMatchObject({ role: "button", name: saving, disabled: true });
          expect(app.accessibility(`id:${from}-cancel`)).toMatchObject({ role: "button", name: cancel, disabled: true });
          await expect(app.press(`id:${from}-save`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          await expect(app.press(`id:${from}-cancel`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          await app.submit(`id:${from}-input`);
          expect(app.shows(`id:${from}-saving-icon`)).toBe(true);
          expect(probeCount(app, `${from}:rename`)).toBe(1);
          return;
        default:
          expect(app.shows(`id:${from}-input`)).toBe(false);
          expect(app.texts()).toContain("feature/quotes");
      }
      expect(probeCount(app, `${from}:rename`)).toBe(0);
    });
  }
});
