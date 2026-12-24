import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { snippetAliasesFieldStates } from "../../src/ui/snippet-aliases-field.states";
import interactions from "../../units/snippet-aliases-field/interactions.json";
import reactDark from "../../units/snippet-aliases-field/react.dark.layout.json";
import reactLight from "../../units/snippet-aliases-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "snippet-aliases-field";
const empty = `${unit}-empty`;
const base = `${unit}-base`;
const single = `${unit}-single`;
const narrow = `${unit}-narrow`;

type Outcome = { id: string; changes: number; added?: string[]; removed?: string; draft?: string };
const outcomes = new Map<string, Outcome>([
  ["enter", { id: empty, changes: 1, added: ["review"], draft: "" }],
  ["separators", { id: empty, changes: 2, added: ["lint", "test"], draft: "release" }],
  ["blur", { id: empty, changes: 1, added: ["publish"], draft: "" }],
  ["backspace", { id: base, changes: 1, added: ["build", "review"], removed: "release", draft: "" }],
  ["remove", { id: base, changes: 1, added: ["build", "release"], removed: "review" }],
  ["clear", { id: single, changes: 1, removed: "review", draft: "" }],
  ["keyboard-remove", { id: base, changes: 1, added: ["review", "release"], removed: "build" }],
  ["hover-remove", { id: base, changes: 0, added: ["build", "review", "release"] }],
  ["focus-background", { id: narrow, changes: 1, added: ["x"], draft: "" }],
]);

function callCount(app: App, id: string) {
  return probeCount(app, `${id}:onChange`);
}

describe("SnippetAliasesField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of snippetAliasesFieldStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected).toBeDefined();
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names the editor and every remove button in the active language", async () => {
    const app = await openUnit(unit);
    for (const { id, props } of snippetAliasesFieldStates) {
      const field = app.accessibility(`id:${id}-input`);
      expect(field).toMatchObject({ name: "Aliasse", disabled: false });
      expect(field?.role).toBeUndefined();
      expect(app.value(`id:${id}-input`)).not.toBeNull();
      for (const alias of props.aliases) {
        expect(app.accessibility(`id:${id}-remove-${alias}`)).toMatchObject({
          role: "button", name: `Alias ${alias} entfernen`, disabled: false,
        });
      }
    }
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit);
      const outcome = outcomes.get(id.slice(unit.length + 1));
      if (!outcome) throw new Error(`No expected outcome for ${id}`);
      for (const step of steps) {
        // The field itself hears the pointer going down, which is not a press to the test host.
        if ("press" in step && step.press === narrow) await app.drag(`id:${narrow}`, { x: 0, y: 0 });
        else if ("press" in step && step.press) await app.press(`id:${step.press}`);
        else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        else if ("type" in step && step.type && step.text) await app.type(`id:${step.type}`, step.text);
        else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      expect(callCount(app, outcome.id)).toBe(outcome.changes);
      for (const alias of outcome.added ?? []) expect(app.count(`id:${outcome.id}-chip-${alias}`)).toBe(1);
      if (outcome.removed) expect(app.count(`id:${outcome.id}-chip-${outcome.removed}`)).toBe(0);
      if (outcome.draft !== undefined) expect(app.value(`id:${outcome.id}-input`)).toBe(outcome.draft);
    });
  }

  test("a paste adds valid, distinct names in order and keeps the unfinished name", async () => {
    const app = await openUnit(unit);
    const input = `id:${base}-input`;
    await app.paste(input, { text: "BUILD,_invalid,##l!int lint,test next" });
    expect(callCount(app, base)).toBe(1);
    expect(app.texts().filter((text) => ["#build", "#lint", "#test"].includes(text))).toEqual(["#build", "#lint", "#test"]);
    expect(app.count(`id:${base}-chip-_invalid`)).toBe(0);
    expect(app.count(`id:${base}-chip-BUILD`)).toBe(0);
    expect(app.value(input)).toBe("next");
  });

  test("committing an empty, invalid or duplicate name leaves the aliases unchanged", async () => {
    const app = await openUnit(unit);
    const input = `id:${base}-input`;
    for (const text of ["_invalid", "BUILD"]) {
      await app.type(input, text);
      await app.submit(input);
      expect(app.value(input)).toBe("");
    }
    await app.submit(input);
    expect(callCount(app, base)).toBe(0);
  });

  test("a separator entered on its own clears immediately without changing any aliases", async () => {
    const app = await openUnit(unit);
    const input = `id:${base}-input`;
    await app.type(input, ",");
    expect(app.value(input)).toBe("");
    expect(callCount(app, base)).toBe(0);
    await app.keyboard.press("backspace");
    expect(app.count(`id:${base}-chip-release`)).toBe(0);
    expect(callCount(app, base)).toBe(1);
  });
});
