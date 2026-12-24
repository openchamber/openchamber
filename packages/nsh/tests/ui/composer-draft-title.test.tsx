import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { composerDraftTitleStates } from "../../src/ui/composer-draft-title.states";
import reactDark from "../../units/composer-draft-title/react.dark.layout.json";
import reactLight from "../../units/composer-draft-title/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "composer-draft-title";
const picker = `${unit}-picker`;

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

describe("renderDraftTitle", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every heading has React's height, fill and text in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme });
      for (const { id } of composerDraftTitleStates) {
        const expected = reference.nodes.find((node: ReferenceNode) => node.testID === id);
        expect(expected).toBeDefined();
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: expected?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected?.background });
      }
      const texts = app.texts().map((text) => text.trim());
      const expectedTexts = reference.nodes.flatMap((node: ReferenceNode) => node.text ? [node.text.trim()] : []);
      expect(expectedTexts.length).toBeGreaterThan(0);
      for (const text of expectedTexts) expect(texts).toContain(text);
    });
  }

  test("the inserted project is plain text: no title has a button", async () => {
    const app = await openUnit(unit);
    expect(app.texts()).toContain("What will this lead take on in lead?");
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
    expect(texts).toContain("acme / {project}");
    expect(texts).toContain("على ماذا نعمل في ⁨OpenChamber Infrastructure⁩؟");
    expect(texts).toContain("What are we working on in ⁨البنية التحتية⁩?");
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
