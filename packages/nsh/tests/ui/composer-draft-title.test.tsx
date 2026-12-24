import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { composerDraftTitleStates } from "../../src/ui/composer-draft-title.states";
import reactDark from "../../units/composer-draft-title/react.dark.layout.json";
import reactLight from "../../units/composer-draft-title/react.light.layout.json";
import { isEmptyInBoth } from "../helpers/empty-box";
import { openUnit } from "../helpers/open-unit";
import { reactTextPieces } from "../helpers/react-text";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const unit = "composer-draft-title";
const LINE = 36;
const picker = `${unit}-picker`;

type ReferenceNode = {
  testID: string;
  bounds: { width: number; height: number };
  background: string | null;
  text: string | null;
};

describe("renderDraftTitle", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every heading has React's height, fill and text in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      const texts = app.texts();
      for (const { id } of composerDraftTitleStates) {
        const expected = reference.nodes.find((node: ReferenceNode) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        if (isEmptyInBoth(app, id, expected)) continue;
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactHeightAroundLines(app, reference.nodes, id, { lines: [LINE] });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
        const heading = reference.nodes.filter(({ testID }: ReferenceNode) => [id, `${id}-prefix`, `${id}-project`, `${id}-suffix`].includes(testID))
          .map(({ text }: ReferenceNode) => text ?? "").join("");
        expect(app.accessibility(`id:${id}`)?.name).toBe(heading);
        expect({ heading, drawn: reactTextPieces(texts, heading) !== null }).toEqual({ heading, drawn: true });
      }
    });
  }

  test("the inserted project is plain text: no title has a button", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(`id:${picker}`)).toMatchObject({ role: "header", name: "What will this lead take on in lead?" });
    expect(app.count("role:button")).toBe(0);
    expect(app.accessibility(`id:${picker}-project`)?.role).not.toBe("button");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(app.count("role:button")).toBe(0);
  });

  test("renders plain titles and leaves unfilled or subsequent slots unchanged", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    expect(texts).toContain("What are we working on?");
    expect(texts).toContain("What are we working on in {project}?");
    for (const [state, name] of [
      ["first-slot", "acme / {project}"],
      ["rtl", "على ماذا نعمل في ⁨OpenChamber Infrastructure⁩؟"],
      ["rtl-label", "What are we working on in ⁨البنية التحتية⁩?"],
    ]) expect(app.accessibility(`id:${unit}-${state}`)?.name).toBe(name);
    for (const state of ["no-project", "empty-label", "no-slot", "empty"]) {
      expect(app.count(`id:${unit}-${state}-project`)).toBe(0);
    }
    const above = app.layout(`id:${unit}-no-slot`);
    const below = app.layout(`id:${unit}-first-slot`);
    const gapsAroundEmptyTitle = (below?.y ?? NaN) - (above ? above.y + above.height : NaN);
    expect(gapsAroundEmptyTitle).toBe(24);
  });

  test("a title that fits keeps its words before the project on the project's line", async () => {
    const app = await openUnit(unit);
    const prefix = app.layout(`id:${unit}-static-prefix`);
    const project = app.layout(`id:${unit}-static-project`);
    expect(prefix).not.toBeNull();
    expect(project).not.toBeNull();
    if (!prefix || !project) return;
    expect(prefix.y).toBe(project.y);
    expect(prefix.height).toBeLessThanOrEqual(project.height + 1);
  });
});
