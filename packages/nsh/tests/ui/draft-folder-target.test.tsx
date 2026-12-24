import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { draftFolderActions, draftFolderTargetStates } from "../../src/ui/draft-folder-target.states";
import interactions from "../../units/draft-folder-target/interactions.json";
import reactDark from "../../units/draft-folder-target/react.dark.layout.json";
import reactLight from "../../units/draft-folder-target/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "draft-folder-target";
const base = "draft-folder-target-base";
const initial = "En la carpeta Plans";
const renamed = "En la carpeta Renamed";

async function openFixture(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitUntil(() => app.shows(`id:${base}-text`));
  return app;
}

describe("DraftFolderTarget", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the live target and its contents have React's height and fill, ${scheme}`, async () => {
      const app = await openFixture(scheme);
      for (const id of [base, `${base}-icon`, `${base}-text`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React did not render ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  for (const state of draftFolderTargetStates.slice(1)) {
    test(`shows the resolved destination for ${state.id}`, async () => {
      const app = await openUnit(state.id);
      await app.waitFor("id:fixture");
      if (state.props.open && state.props.folderName) {
        await app.waitFor(`id:${state.id}-text`);
        expect(app.accessibility(`id:${state.id}-text`)?.name).toContain(state.props.folderName);
      } else {
        // The frame stays without a height; only the fixture's 16 px padding is left.
        expect(app.layout("id:fixture")).toMatchObject({ width: state.width + 32, height: 32 });
        expect(app.count(`id:${state.id}`)).toBe(0);
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openFixture();
    const texts = app.texts();
    const nodes: { text?: string }[] = reactLight.nodes;
    for (const node of nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the destination is readable and the folder glyph is decorative", async () => {
    const app = await openFixture();
    expect(app.accessibility(`id:${base}-text`)?.name).toBe(initial);
    expect(app.accessibility(`id:${base}-icon`)).toBeNull();
    for (const { id } of draftFolderActions) {
      const reference = reactLight.nodes.find((node: { testID: string | null }) => node.testID === id);
      expect(app.accessibility(`id:${id}`)?.role).toBe("button");
      expect(reference?.text).toBeTruthy();
      expect(app.accessibility(`id:${id}`)?.name).toBe(reference?.text);
    }

    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.waitUntil(() => probeCount(app, draftFolderActions[0].id) === 1);
    expect(app.accessibility(`id:${base}-text`)?.name).toBe(renamed);
  });

  test("hovering the truncated destination reveals the full name", async () => {
    const target = `${unit}-narrow`;
    const app = await openUnit(target);
    await app.waitFor(`id:${target}-text`);
    const fullName = app.accessibility(`id:${target}-text`)?.name;
    const count = () => app.texts().filter((text) => text === fullName).length;
    const before = count();
    expect(fullName).toBeTruthy();
    await app.hover(`id:${target}`);
    await app.waitUntil(() => count() === before + 1);
    // React shows the name in the browser's own title, which goes away with the pointer.
    await app.hover("id:fixture");
    await app.waitUntil(() => count() === before);
  });

  for (const { id, steps } of interactions.filter((entry) => entry.from === base)) {
    test(id, async () => {
      const app = await openFixture();
      const pressed = new Map<string, number>();
      for (const step of steps) {
        if ("press" in step && step.press) {
          const target = step.press;
          const count = (pressed.get(target) ?? 0) + 1;
          pressed.set(target, count);
          await app.press(`id:${target}`);
          await app.waitUntil(() => probeCount(app, target) === count);
          if (target === draftFolderActions[1].id && count === 1) {
            expect(app.count(`id:${base}`)).toBe(0);
          }
        } else if ("hover" in step && step.hover) {
          await app.hover(`id:${step.hover}`);
        } else if ("key" in step && step.key === "Escape") {
          await app.keyboard.press("escape");
        } else if ("waitFor" in step && step.waitFor) {
          await app.waitUntil(() => app.shows(`id:${step.waitFor}`));
        }
      }

      const label = app.accessibility(`id:${base}-text`)?.name;
      if (id === `${unit}-out-of-scope` || id === `${unit}-deleted`) {
        expect(label).toBeUndefined();
      } else {
        expect(label).toBe(id === `${unit}-renamed` ? renamed : initial);
      }
      for (const action of draftFolderActions) {
        expect(probeCount(app, action.id)).toBe(pressed.get(action.id) ?? 0);
      }
    });
  }
});
