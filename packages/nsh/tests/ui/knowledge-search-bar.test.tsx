import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { knowledgeSearchBarNoMatch, knowledgeSearchBarStates } from "../../src/ui/knowledge-search-bar.states";
import interactions from "../../units/knowledge-search-bar/interactions.json";
import reactDark from "../../units/knowledge-search-bar/react.dark.layout.json";
import reactLight from "../../units/knowledge-search-bar/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "knowledge-search-bar";
const base = `${unit}-base`;
const field = `id:${base}-input`;
const close = `id:${base}-close`;
const tooltip = `id:${base}-tooltip`;
const noResults = `id:${base}-status`;
const reference = { light: reactLight, dark: reactDark } satisfies Record<"light" | "dark", ReferenceDump>;

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if ("press" in step && step.press !== undefined) await app.press(`id:${step.press}`);
    else if ("type" in step && step.type !== undefined) await app.type(`id:${step.type}`, step.text);
    else if ("hover" in step && step.hover !== undefined) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
    else if (step.waitFor !== undefined) {
      await app.waitFor(`id:${step.waitFor}`);
      if (step.waitFor.endsWith("-tooltip")) await app.clock?.runFor(300);
    }
  }
}

describe("KnowledgeSearchBar", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`each state matches React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const dump: ReferenceDump = reference[scheme];
      for (const { id, initiallyOpen, query } of knowledgeSearchBarStates) {
        const barID = initiallyOpen === false ? `${id}-open` : id;
        expect(dump.nodes.some((node) => node.testID === `${id}-frame`)).toBe(true);
        expect(dump.nodes.some((node) => node.testID === barID)).toBe(true);
        expect(app.count(`id:${barID}`)).toBe(1);
        if (initiallyOpen === false) continue;
        expect(app.value(`id:${id}-input`)).toBe(query);
        expect(app.count(`id:${id}-status`)).toBe(query === knowledgeSearchBarNoMatch ? 1 : 0);
      }
      expectReferenceBoxes(app, dump);
      expect(app.texts().filter((text) => text === "No results")).toHaveLength(2);
    });
  }

  test("the field and close button have their own accessible names and are enabled", async () => {
    const app = await openUnit(unit, {}, { case: base });
    expect(app.accessibility(`id:${base}`)?.role).toBe("search");
    expect(app.accessibility(field)).toMatchObject({ name: "Search OpenChamber" });
    expect(app.value(field)).not.toBeNull();
    expect(app.accessibility(close)).toMatchObject({ role: "button", name: "Close search" });
    expect(app.enabled(field)).toBe(true);
    expect(app.enabled(close)).toBe(true);
    expect(app.accessibility(`id:${base}-icon`)).toBeNull();
    expect(app.accessibility(`id:${base}-close-icon`)).toBeNull();
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, { colorScheme: "light", clock: {} }, { case: from });
      expect(app.shows(tooltip)).toBe(false);
      await play(app, steps);
      switch (id) {
        case "typed-no-results":
          expect(app.value(field)).toBe(knowledgeSearchBarNoMatch);
          expect(app.shows(noResults)).toBe(true);
          expect(app.texts()).toContain("No results");
          expect(probeCount(app, `${base}:query:${knowledgeSearchBarNoMatch}`)).toBe(1);
          await app.clear(field);
          expect(app.value(field)).toBe("");
          expect(app.shows(noResults)).toBe(false);
          break;
        case "hover-tooltip":
        case "keyboard-tooltip": {
          expect(app.texts()).toContain("Close search");
          expect(app.layout(tooltip)?.y).toBe((app.layout(close)?.y ?? 0) + 30);
          expectReactBox({ id: close, hover: app.viewStyle(close)?.backgroundColor }, {
            id: close, hover: referenceState(reference.light, `${base}-close`, "hover"),
          });
          expect(probeCount(app, `${base}:close`)).toBe(0);
          if (id === "hover-tooltip") {
            await app.hover(field);
            await app.waitUntil(() => !app.shows(tooltip));
          }
          break;
        }
        case "dismiss-keyboard-tooltip":
        case "leave-keyboard-tooltip":
          await app.waitUntil(() => !app.shows(tooltip));
          expect(app.shows(field)).toBe(true);
          expect(probeCount(app, `${base}:close`)).toBe(0);
          break;
        case "reopen":
          expect(app.value(field)).toBe("");
          expect(app.shows(noResults)).toBe(false);
          expect(probeCount(app, `${base}:close`)).toBe(1);
          expect(probeCount(app, `${base}:open`)).toBe(1);
          await app.keyboard.press("escape");
          expect(probeCount(app, `${base}:close`)).toBe(2);
          break;
        default:
          expect(app.shows(field)).toBe(false);
          expect(app.shows(tooltip)).toBe(false);
          expect(probeCount(app, `${base}:close`)).toBe(1);
      }
    });
  }

  test("a touch hold shows the hint without closing the bar", async () => {
    const app = await openUnit(unit, { clock: {} }, { case: base });
    if (!headless(app)) return;
    await app.touch([{ id: 1, actions: [{ type: "down", target: close }] }]);
    await app.clock?.runFor(500);
    expect(app.shows(tooltip)).toBe(false);
    await app.clock?.runFor(450);
    expect(app.shows(tooltip)).toBe(true);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    expect(probeCount(app, `${base}:close`)).toBe(0);
    await app.clock?.runFor(1900);
    expect(app.shows(tooltip)).toBe(false);
    await app.press(close);
    expect(probeCount(app, `${base}:close`)).toBe(1);
  });

  test("Return keeps the field focused, and Escape does not close it during composition", async () => {
    const app = await openUnit(unit, {}, { case: base });
    await app.keyboard.press("enter");
    expect(probeCount(app, `${base}:close`)).toBe(0);
    await app.keyboard.press("escape");
    expect(probeCount(app, `${base}:close`)).toBe(1);
    await app.press(`id:${base}-open`);
    await app.compose(field, "ni");
    await app.keyboard.press("escape");
    expect(app.value(field)).toBe("");
    expect(probeCount(app, `${base}:close`)).toBe(1);
    await app.compose(field, "");
    await app.keyboard.press("escape");
    expect(probeCount(app, `${base}:close`)).toBe(2);
  });

  test("typing into the initially focused selection replaces the whole query in a native window", async () => {
    const id = `${unit}-matches`;
    const app = await openUnit(unit, {}, { case: id });
    const input = `id:${id}-input`;
    expect(app.value(input)).toBe("notes");
    if (headless(app)) {
      await app.keyboard.press("escape");
      expect(probeCount(app, `${id}:close`)).toBe(1);
    } else {
      await app.keyboard.press("t");
      expect(app.value(input)).toBe("t");
      expect(probeCount(app, `${id}:query:t`)).toBe(1);
    }
  });
});
