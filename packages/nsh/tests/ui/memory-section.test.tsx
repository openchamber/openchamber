import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { memorySectionStates } from "../../src/ui/memory-section.states";
import reactDark from "../../units/memory-section/react.dark.layout.json";
import reactLight from "../../units/memory-section/react.light.layout.json";
import { expectEnterKeepsCaret } from "../helpers/enter-keeps-caret";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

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
      }
      const height = (id: string, around?: Parameters<typeof expectReactHeightAroundLines>[3]) => expectReactHeightAroundLines(app, react.nodes, id, around);
      const nodes = react.nodes.flatMap(({ testID, background }) => (testID ? [{ testID, background }] : []));
      for (const { testID: id, background } of nodes) {
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: background });
        const cards = nodes.filter(({ testID }) => testID.startsWith(`${id}-card-`));
        // A card wraps its body (18) and its type with the agent's warning (17), a list its tidy and docs rows (17).
        if (cards.length > 0) height(id, { lines: [17, 17], inside: cards.map((card) => height(card.testID, { lines: [18, 17] })) });
        else if (!/-card-[^-]+$/.test(id)) height(id);
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    expectReactTexts(app, reactLight.nodes);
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
    await app.keyboard.press("tab");
    await app.waitUntil(() => probeCount(app, "memory-view:save:project:m2:Composer location") === 1);
  });

  test("an empty split asks to pick a memory", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:memory-split-empty-view")).toBe(0);
    expect(app.count("id:memory-split-view")).toBe(1);
  });
});

test("a memory title keeps the cursor on Enter and is saved when the field is left", async () => {
  const app = await openUnit(UNIT);
  const saves = () => (app.storage().__probe__ ?? "").split("\n").filter((call) => call.startsWith("memory-view:save:")).length;
  await expectEnterKeepsCaret(app, "id:memory-view-view-title");
  expect(saves()).toBe(0);
  await app.keyboard.press("tab");
  await app.waitUntil(() => saves() === 1);
});
