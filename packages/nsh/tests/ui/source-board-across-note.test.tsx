import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { literal } from "../helpers/selector";
import type { App } from "nsh/test";

import { sourceBoardAcrossNoteStates } from "../../src/ui/source-board-across-note.states";
import interactions from "../../units/source-board-across-note/interactions.json";
import reactDark from "../../units/source-board-across-note/react.dark.layout.json";
import reactLight from "../../units/source-board-across-note/react.light.layout.json";
import { expectReactTexts } from "../helpers/react-text";
import { heightAroundTexts } from "../helpers/wrapped-text";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `source-board-across-note-${part}`;
const selector = (testID: string) => `id:${testID}`;
const visible = (app: App, testID: string) => app.shows(selector(testID));
const fill = (app: App, testID: string) => app.viewStyle(selector(testID))?.backgroundColor ?? null;
const one = "مستودع واحد غير مشمول";
const heading = "المستودعات غير المشمولة";
const unreadable = "تعذّرت قراءته";
const isolated = (text: string) => `\u2068${text}\u2069`;

const reasons = [
  ["work", `موجود على ${isolated("Forgejo")} الذي لا تبحث فيه هذه القائمة`],
  ["client", `لا يوجد مستودع ${isolated("GitLab")} يمكن قراءته`],
  ["lib/shared", `لا يوجد مستودع ${isolated("GitLab")} يمكن قراءته`],
  ["tools", `لا يوجد حساب ${isolated("GitLab")} متصل به`],
  ["server", `تعذّر استخدام حساب ${isolated("GitLab")} الخاص به`],
  ["archives/archived-repository-with-a-very-long-display-name", unreadable],
] as const;

function expectRows(app: App, state: string, rows: readonly (readonly [string, string])[]) {
  for (const [index, [name, reason]] of rows.entries()) {
    const row = selector(id(`${state}-row-${index}`));
    expect(app.count(`${row} >> text:${literal(name)}`)).toBe(1);
    expect(app.count(`${row} >> text:${reason}`)).toBe(1);
    expect(app.layout(`${row}-name`)?.y).toBeLessThan(app.layout(`${row}-reason`)?.y ?? 0);
    expect(app.accessibility(row)?.role ?? null).toBeNull();
  }
}

describe("SourceBoardAcrossNote", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws the same frames, triggers and visible rows as React in ${scheme}`, async () => {
      const app = await openUnit("source-board-across-note", { colorScheme: scheme });
      await app.waitFor(selector(id("reasons-row-5")));
      const matrix = sourceBoardAcrossNoteStates.flatMap(({ id: state, props }) => [
        `${state}-frame`,
        ...(props.leftOut.length > 0 ? [state] : []),
        ...(props.defaultOpen ? [
          `${state}-label`,
          ...props.leftOut.flatMap((_, index) => [`${state}-row-${index}`, `${state}-row-${index}-name`, `${state}-row-${index}-reason`]),
        ] : []),
      ]);
      expect(react.nodes.map((node: { testID: string }) => node.testID).sort()).toEqual(matrix.sort());
      for (const node of react.nodes) {
        const reason = node.testID.match(/^.*-row-\d+(?=(-reason)?$)/)?.[0];
        const written = reason && react.nodes.find(({ testID }: { testID: string }) => testID === `${reason}-reason`)?.bounds.height;
        const around = (height: number | undefined, text: number | undefined) =>
          reason ? heightAroundTexts(height, [{ height: text, line: 17 }]) : height;
        expectReactBox({ id: node.testID, height: around(app.layout(selector(node.testID))?.height, app.layout(selector(`${reason}-reason`))?.height), fill: fill(app, node.testID) }, {
          id: node.testID, height: around(node.bounds.height, written) ?? 0, fill: node.background,
        });
      }
      expectReactTexts(app, react.nodes);
      expect(visible(app, id("empty"))).toBe(false);
      expect(visible(app, id("single-label"))).toBe(false);
    });
  }

  test("names the trigger and reports all six exclusions in order", async () => {
    const app = await openUnit("source-board-across-note");
    await app.waitFor(selector(id("reasons-row-5")));
    for (const [state, name, expanded] of [
      ["single", one, false], ["narrow", one, false], ["rtl", one, false], ["reasons", "6 مستودعات غير مشمولة", true],
    ] as const) {
      const trigger = app.accessibility(selector(id(state)));
      expect(trigger).toMatchObject({ role: "button", name, disabled: false });
      expect(trigger?.expanded ?? false).toBe(expanded);
    }
    expect(app.texts()).toContain(heading);
    expectRows(app, "reasons", reasons);
  });

  const keys = new Map([
    ["Escape", "escape"], ["Enter", "enter"], ["Tab", "tab"], ["Space", "space"],
    ["ArrowDown", "down"], ["ArrowUp", "up"],
  ]);

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit("source-board-across-note");
      let opened = interaction.from;
      for (const step of interaction.steps) {
        if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
        if ("press" in step && step.press) {
          if (interaction.id === id("tab-focused")) {
            // The test host's press leaves the keyboard focus alone, and closing gives it back to where it was.
            for (let presses = 0; presses < 6 && fill(app, step.press) === null; presses++) await app.keyboard.press("tab");
            await app.keyboard.press("enter");
            await app.waitUntil(() => probeCount(app, `${step.press}:open`) === 1);
          } else {
            await app.press(selector(step.press));
          }
          if (step.press !== id("empty-frame")) {
            opened = step.press;
            expect(probeCount(app, `${opened}:open`)).toBe(1);
          }
        }
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if ("key" in step && step.key) {
          const key = keys.get(step.key);
          if (!key) throw new Error(`Unknown interaction key: ${step.key}`);
          await app.keyboard.press(key);
          if ("opens" in step && step.opens) {
            opened = step.opens;
            await app.waitUntil(() => probeCount(app, `${opened}:open`) === 1);
          }
          if (step.key === "Escape") {
            await app.waitUntil(() => !visible(app, `${opened}-label`));
            expect(app.accessibility(selector(opened))?.expanded ?? false).toBe(false);
            expect(probeCount(app, `${opened}:close`)).toBe(1);
          }
        }
      }
      switch (interaction.id) {
        case "source-board-across-note-trigger-hovered":
        case "source-board-across-note-tab-focused": {
          const target = id("single");
          const reference = reactLight.nodes.find((node: { testID: string }) => node.testID === target);
          expectReactBox({ id: target, hover: fill(app, target) }, { id: target, hover: reference?.states.hover.background });
          expect(probeCount(app, `${target}:open`)).toBe(0);
          if (interaction.id === id("tab-focused")) {
            await app.keyboard.press("enter");
            await app.waitFor(selector(`${target}-label`));
            expect(probeCount(app, `${target}:open`)).toBe(1);
          }
          break;
        }
        case "source-board-across-note-narrow-opened":
          expectRows(app, "narrow", [["/external/mirror", `موجود على ${isolated("sourcehut")} الذي لا تبحث فيه هذه القائمة`]]);
          expect(app.accessibility(selector(opened))?.expanded).toBe(true);
          break;
        case "source-board-across-note-rtl-opened":
          expectRows(app, "rtl", [["الأدوات", "لا يوجد مستودع  يمكن قراءته"]]);
          expect(app.accessibility(selector(opened))?.expanded).toBe(true);
          expect(app.layout(selector(opened))?.x ?? 0).toBeGreaterThan(180);
          break;
        case "source-board-across-note-closed-by-trigger":
        case "source-board-across-note-closed-from-outside":
          await app.waitUntil(() => !visible(app, `${opened}-label`));
          expect(app.accessibility(selector(opened))?.expanded ?? false).toBe(false);
          expect(probeCount(app, `${opened}:close`)).toBe(1);
          break;
        default:
          expectRows(app, "single", [["client", unreadable]]);
          expect(app.accessibility(selector(opened))?.expanded).toBe(true);
          expect(probeCount(app, `${opened}:open`)).toBe(2);
      }
    });
  }
});
