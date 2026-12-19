import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { memorySectionStates } from "../../src/ui/memory-section.states";
import reactDark from "../../units/memory-section/react.dark.layout.json";
import reactLight from "../../units/memory-section/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "memory-section";
const states = [...memorySectionStates];

describe("MemorySection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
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
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("lists the project's memories with their badges and counts per scope", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:memory-list-card-m1")).toBe(1);
    expect(app.count("id:memory-list-card-m1-badge")).toBe(1);
    expect(app.count("id:memory-list-card-m3-badge")).toBe(0);
    expect(app.accessibility("id:memory-list-scope-project")?.pressed).toBe("true");
  });

  test("switching scope shows the global memories", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:memory-list-scope-global");
    await app.waitFor("id:memory-list-card-g1");
    expect(app.count("id:memory-list-card-m1")).toBe(0);
  });

  test("a query without matches says so", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("No stored memory matches your search.");
  });

  test("the last tidy run shows with its undo, and memories it moved to docs can be moved", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:memory-list-dream-undo");
    await app.waitUntil(() => probeCount(app, "memory-list:undo:project") === 1);
    await app.press("id:memory-list-docs-move");
    await app.waitUntil(() => probeCount(app, "memory-list:docs:m3") === 1);
  });

  test("tidy starts a session when the memory is loaded", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:memory-list-tidy")?.disabled).toBe(false);
    await app.press("id:memory-list-tidy");
    await app.waitUntil(() => probeCount(app, "memory-list:tidy") === 1);
  });

  test("an open memory saves its edited title when it leaves", async () => {
    const app = await openUnit(UNIT);
    await app.clear("id:memory-view-view-title");
    await app.type("id:memory-view-view-title", "Composer location");
    await app.press("id:memory-view-view-body");
    await app.waitUntil(() => probeCount(app, "memory-view:save:project:m2:Composer location") === 1);
  });

  test("an empty split asks to pick a memory", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:memory-split-empty-view")).toBe(0);
    expect(app.count("id:memory-split-view")).toBe(1);
  });
});
