import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { knowledgeComposerStates } from "../../src/ui/knowledge-composer.states";
import reactDark from "../../units/knowledge-composer/react.dark.layout.json";
import reactLight from "../../units/knowledge-composer/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const ids = knowledgeComposerStates.flatMap((state) => [state.id, `${state.id}-field`, `${state.id}-add`]);

describe("KnowledgeComposer", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every composer is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("knowledge-composer", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
        const wraps = id === "knowledge-plan" || id === "knowledge-plan-field";
        expectReactHeightAroundLines(app, react.nodes, id, { lines: wraps ? [21] : [] });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("knowledge-composer");
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) {
      if (!node.text) continue;
      if (node.testID?.endsWith("-field")) expect(app.value(`id:${node.testID}`)).toBe(node.text);
      else expect(texts).toContain(node.text);
    }
  });

  test("Add is named by its label and needs text", async () => {
    const app = await openUnit("knowledge-composer");
    expect(app.accessibility("id:knowledge-note-add")).toMatchObject({ role: "button", name: "Add note", disabled: true });
    expect(app.texts()).toContain(t("rightSidebar.contextNotesTodo.composer.add"));
    await app.type("id:knowledge-note-field", "Check the lockfile");
    expect(app.enabled("id:knowledge-note-add")).toBe(true);
    await app.press("id:knowledge-note-add");
    expect(probeCount(app, "knowledge-note:submit:Check the lockfile")).toBe(1);
  });

  test("Return adds a single-line note", async () => {
    const app = await openUnit("knowledge-composer");
    await app.type("id:knowledge-note-field", "Rotate the token");
    await app.submit("id:knowledge-note-field");
    expect(probeCount(app, "knowledge-note:submit:Rotate the token")).toBe(1);
  });

  test("a refused add puts the text back", async () => {
    const app = await openUnit("knowledge-composer");
    await app.press("id:knowledge-plan-add");
    expect(probeCount(app, "knowledge-plan:submit:Move the index to disk, then drop the cache.")).toBe(1);
    await app.waitUntil(() => app.enabled("id:knowledge-plan-add"));
  });

  test("the counter shows near the limit, and a disabled composer adds nothing", async () => {
    const app = await openUnit("knowledge-composer");
    expect(app.texts()).toContain("46/50");
    expect(app.count("id:knowledge-note-counter")).toBe(0);
    expect(app.enabled("id:knowledge-disabled-add")).toBe(false);
  });
});
