import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { referenceBranchRowCanChange, referenceBranchRowStates } from "../../src/ui/reference-branch-row.states";
import reactDark from "../../units/reference-branch-row/react.dark.layout.json";
import reactLight from "../../units/reference-branch-row/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const row = (state: string, part: string) => `id:reference-branch-row-${state}-row-${part}`;
const ids = referenceBranchRowStates.map((state) => state.id);

describe("ReferenceBranchRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state and its cells have React's heights and fills, ${scheme}`, async () => {
      const app = await openUnit("reference-branch-row", { colorScheme: scheme });
      const compared = react.nodes.filter((node: { testID: string | null }) => node.testID !== null && node.testID !== "fixture" && !node.testID.endsWith("-change-base"));
      expect(compared.length).toBeGreaterThanOrEqual(ids.length * 3);
      for (const node of compared) {
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });

    test(`the base change control is where React offers it, ${scheme}`, async () => {
      const app = await openUnit("reference-branch-row", { colorScheme: scheme });
      for (const id of ids) {
        const inReact = react.nodes.some((node: { testID: string | null }) => node.testID === `${id}-row-change-base`);
        expect({ id, offered: app.count(`id:${id}-row-change-base`) > 0 }).toEqual({ id, offered: inReact });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("reference-branch-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the label names the branch row and the value shows head → base or the base alone", async () => {
    const app = await openUnit("reference-branch-row");
    expect(app.accessibility(row("heads", "label"))?.name).toBe(t("references.picker.preview.branch"));
    expect(app.accessibility(row("heads", "head"))?.name).toBe("feature/preview-layout");
    expect(app.accessibility(row("heads", "base"))?.name).toBe("main");
    expect(app.count(row("base-only", "head"))).toBe(0);
    expect(app.accessibility(row("base-only", "base"))?.name).toBe("main");
  });

  test("the base change is offered only with branch write access, the host's base change, a read context and a refresh", async () => {
    const app = await openUnit("reference-branch-row");
    for (const id of ids) {
      expect({ id, offered: app.count(`id:${id}-row-change-base`) > 0 }).toEqual({ id, offered: referenceBranchRowCanChange(id) });
    }
  });

  test("head comes before base in reading order, in both directions", async () => {
    const app = await openUnit("reference-branch-row");
    const ltrHead = app.layout(row("heads", "head"));
    const ltrBase = app.layout(row("heads", "base"));
    expect((ltrHead?.x ?? 0) < (ltrBase?.x ?? 0)).toBe(true);
    const rtlHead = app.layout(row("rtl", "head"));
    const rtlBase = app.layout(row("rtl", "base"));
    expect((rtlHead?.x ?? 0) > (rtlBase?.x ?? 0)).toBe(true);
  });

  test("long branch names shorten in a narrow row, and the base change control follows them as in React", async () => {
    const app = await openUnit("reference-branch-row");
    const frame = app.layout("id:reference-branch-row-narrow");
    const base = app.layout(row("narrow", "base"));
    const control = app.layout(row("narrow", "change-base"));
    const react = (id: string) => reactLight.nodes.find((node: { testID: string | null }) => node.testID === id)?.bounds;
    const reactFrame = react("reference-branch-row-narrow");
    const reactControl = react("reference-branch-row-narrow-row-change-base");
    if (!frame || !base || !control || !reactFrame || !reactControl) throw new Error("The narrow row is not drawn");
    expect(base.x + base.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(control.width).toBe(reactControl.width);
    expect(Math.abs((control.x - frame.x) - (reactControl.x - reactFrame.x))).toBeLessThanOrEqual(1);
  });

  test("the base change control is a button named for changing the base", async () => {
    const app = await openUnit("reference-branch-row");
    expect(app.accessibility(row("changeable", "change-base"))?.role).toBe("button");
    expect(app.accessibility(row("changeable", "change-base"))?.name).toBe(t("sourceBoard.base.edit"));
  });
});
