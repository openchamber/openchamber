import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { draftStarterPickerListStates, fixtureMoveTarget, pickerFixturePrefix } from "../../src/ui/draft-starter-picker-list.states";
import interactions from "../../units/draft-starter-picker-list/interactions.json";
import reactDark from "../../units/draft-starter-picker-list/react.dark.layout.json";
import reactLight from "../../units/draft-starter-picker-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const BASE = `${pickerFixturePrefix}-base`;
const SEARCH = "Search commands and skills…";
const keys = new Map([
  ["Tab", "tab"], ["Enter", "return"], ["Space", "space"], ["ArrowDown", "down"],
]);
const outcomes = new Map([
  ["run-highlighted", "run:global:command:first"],
  ["arrow-run", "run:global:command:second"],
  ["remove-enter", "remove:global:command:second"],
  ["remove-space", "remove:global:command:second"],
  ["front-enter", "front:global:command:second:global:command:first"],
  ["press-pick", "pick:command:explore"],
  ["press-share", "share:project:command:verify"],
]);

describe("StarterPickerList", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(pickerFixturePrefix, { colorScheme: scheme });
      for (const expected of react.nodes) {
        const id: string | null = expected.testID;
        if (!id?.startsWith(`${pickerFixturePrefix}-`)) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(pickerFixturePrefix);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  for (const interaction of interactions) {
    const name = interaction.id.slice(pickerFixturePrefix.length + 1);
    test(name, async () => {
      const app = await openUnit(pickerFixturePrefix, { clock: {} });
      for (const step of interaction.steps) {
        if ("key" in step && step.key) await app.keyboard.press(keys.get(step.key) ?? step.key);
        else if ("press" in step && step.press) await app.press(`id:${step.press}`);
        else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      const expected = outcomes.get(name);
      for (const call of new Set(outcomes.values())) {
        expect(probeCount(app, `${interaction.from}:${call}`)).toBe(call === expected ? 1 : 0);
      }
      if (name === "no-matches") {
        expect(app.count(`id:${BASE}-pinned-global:command:first`)).toBe(0);
        await app.keyboard.press("return");
        expect(probeCount(app, `${BASE}:run:global:command:first`)).toBe(0);
      }
    });
  }

  test("a row click, the personal action and the remove button report the chosen starter once", async () => {
    const app = await openUnit(pickerFixturePrefix);
    await app.press(`id:${BASE}-pinned-global:command:second`);
    await app.press(`id:${BASE}-pinned-project:command:publish-share`);
    await app.press(`id:${BASE}-pinned-project:command:verify-remove`);
    expect(probeCount(app, `${BASE}:run:global:command:second`)).toBe(1);
    expect(probeCount(app, `${BASE}:personal:project:command:publish`)).toBe(1);
    expect(probeCount(app, `${BASE}:remove:project:command:verify`)).toBe(1);
    expect(probeCount(app, `${BASE}:run:project:command:publish`)).toBe(0);
    expect(probeCount(app, `${BASE}:run:project:command:verify`)).toBe(0);
  });

  test("sharing updates the same row's actions and the next press makes it personal", async () => {
    const app = await openUnit(pickerFixturePrefix);
    const row = `id:${BASE}-pinned-project:command:verify`;
    await app.press(`${row}-share`);
    expect(app.accessibility(`${row}-share`)).toMatchObject({ name: "Move to my settings" });
    expect(app.count(`${row}-remove`)).toBe(0);
    await app.press(`${row}-share`);
    expect(app.accessibility(`${row}-share`)).toMatchObject({ name: "Move to repository config" });
    expect(app.count(`${row}-remove`)).toBe(1);
    expect(probeCount(app, `${BASE}:share:project:command:verify`)).toBe(1);
    expect(probeCount(app, `${BASE}:personal:project:command:verify`)).toBe(1);
    expect(probeCount(app, `${BASE}:run:project:command:verify`)).toBe(0);
  });

  test("the query matches section and raw command names, and Ctrl+N/P moves the highlight", async () => {
    const app = await openUnit(pickerFixturePrefix);
    const search = `id:${BASE}-root >> label:${SEARCH}`;
    await app.keyboard.press("tab");
    await app.keyboard.press("ctrl+n");
    await app.keyboard.press("return");
    expect(probeCount(app, `${BASE}:run:global:command:second`)).toBe(1);
    await app.keyboard.press("ctrl+p");
    await app.keyboard.press("return");
    expect(probeCount(app, `${BASE}:run:global:command:first`)).toBe(1);

    await app.type(search, "check-release");
    expect(app.shows(`id:${BASE}-pick-command:check-release`)).toBe(true);
    expect(app.shows(`id:${BASE}-pick-skill:style-guide`)).toBe(false);
    await app.keyboard.press("return");
    expect(probeCount(app, `${BASE}:pick:command:check-release`)).toBe(1);

    await app.clear(search);
    await app.type(search, "pinned");
    expect(app.shows(`id:${BASE}-pinned-global:command:first`)).toBe(true);
    expect(app.shows(`id:${BASE}-pick-command:explore`)).toBe(false);
  });

  test("the list names its options and only offers the available starter actions", async () => {
    const app = await openUnit(pickerFixturePrefix);
    for (const { id, overflow, pinnable } of draftStarterPickerListStates) {
      const root = `id:${id}-root`;
      const accessibility = JSON.stringify(app.accessibility(root));
      expect(accessibility).toContain(`"name":"${SEARCH}"`);
      if (overflow.length || pinnable.length) {
        expect(accessibility).toContain('"role":"listbox"');
        expect(accessibility).toContain('"role":"option"');
      }
      for (const { label } of [...overflow, ...pinnable]) {
        expect(accessibility).toContain(`"name":${JSON.stringify(label)}`);
      }
      for (const starter of overflow) {
        const row = `id:${id}-pinned-${starter.id}`;
        const controls = [
          ["front", fixtureMoveTarget(starter) ? "Move to the front" : null],
          ["share", starter.group === "project" ? (starter.shared ? "Move to my settings" : "Move to repository config") : null],
          ["remove", starter.shared ? null : "Remove"],
        ] as const;
        for (const [action, label] of controls) {
          if (label === null) {
            expect(app.count(`${row}-${action}`)).toBe(0);
          } else {
            expect(app.accessibility(`${row}-${action}`)).toMatchObject({ role: "button", name: label, disabled: false });
          }
        }
      }
    }
  });
});
