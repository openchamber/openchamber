import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { multiFileDiffEntryStates } from "../../src/ui/multi-file-diff-entry.states";
import reactDark from "../../units/multi-file-diff-entry/react.dark.layout.json";
import reactLight from "../../units/multi-file-diff-entry/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const prefix = (state: string) => `multi-file-diff-entry-${state}`;
const target = (state: string, part: string) => `id:${prefix(state)}-${part}`;

describe("MultiFileDiffEntry", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("multi-file-diff-entry", { colorScheme: scheme });
      for (const { id } of multiFileDiffEntryStates) {
        const header = `${id}-header`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === header);
        if (!expected) throw new Error(`Missing React layout for ${header}`);
        expectReactBox({ id: expected?.testID, header, height: app.layout(`id:${header}`)?.height, fill: app.viewStyle(`id:${header}`)?.backgroundColor ?? null }, {
          id: expected?.testID, header, height: expected.bounds.height, fill: expected.background,
        });
        const frame = `${id}-frame`;
        const frameOfReact = react.nodes.find((node: { testID: string | null }) => node.testID === frame);
        expectReactBox({ id: frame, height: app.layout(`id:${frame}`)?.height }, { id: frame, height: frameOfReact?.bounds.height });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("multi-file-diff-entry");
    // In a narrow row the folder is squeezed to nothing and only the file's name is left, in React too.
    const narrow = target("narrow", "header");
    const narrowOfReact = reactLight.nodes.find((node: { testID: string | null }) => `id:${node.testID}` === narrow);
    expect(narrowOfReact?.text).toBe("src/a/long/translated/path/підготовка-до-розгортання.ts+3 −1");
    expectReactTexts(app, reactLight.nodes.filter((node: { testID: string | null }) => node !== narrowOfReact));
    expect(app.count(`${narrow} >> text:/підготовка-до-розгортання.ts`)).toBe(1);
    expect(app.count(`${narrow} >> text:+3 −1`)).toBe(1);
  });

  test("large full-file reads need a separate approval before Find uses the full file", async () => {
    const app = await openUnit("multi-file-diff-entry");
    const state = "large-full";
    const id = prefix(state);
    const read = `${id}:full:src/${state}.ts`;
    const find = `${id}:find:src/${state}.ts:true`;
    expect(app.count(`${target(state, "large")} >> text:Large diff (600 changed lines)`)).toBe(1);
    expect(probeCount(app, read)).toBe(0);
    expect(probeCount(app, find)).toBe(0);
    const action = target(state, "render-anyway");
    expect(app.accessibility(action)).toMatchObject({ role: "button", name: "Render anyway", disabled: false });
    await app.press(action);
    await app.waitUntil(() => probeCount(app, read) === 1);
    await app.waitFor(`${target(state, "large")} >> text:Large file`);
    expect(app.count(`${target(state, "large")} >> text:Large diff (very long lines)`)).toBe(0);
    expect(probeCount(app, find)).toBe(0);
    await app.press(action);
    await app.waitUntil(() => probeCount(app, find) === 1);
    expect(app.count(target(state, "large"))).toBe(0);
    expect(app.count(target(state, "viewer"))).toBe(1);
    expect(app.count(`${target(state, "viewer")} >> text:after`)).toBe(1);
    expect(probeCount(app, read)).toBe(1);
  });

  test("selecting a collapsed header expands it and requests just that file and context", async () => {
    const app = await openUnit("multi-file-diff-entry");
    const header = target("collapsed", "header");
    const id = prefix("collapsed");
    expect(app.accessibility(header)).toMatchObject({ role: "button", expanded: false });
    await app.press(header);
    expect(app.accessibility(header)?.expanded).toBe(true);
    await app.waitUntil(() => probeCount(app, `${id}:read:src/collapsed.ts:patch:false`) === 1);
    expect(probeCount(app, `${id}:expanded:src/collapsed.ts:true`)).toBe(1);
    expect(probeCount(app, `${id}:selected:src/collapsed.ts`)).toBe(1);
    expect(probeCount(app, `${prefix("placeholder")}:read:src/placeholder.ts:patch:false`)).toBe(0);
    expect(app.count(target("placeholder", "placeholder"))).toBe(1);
  });

  test("a local retry reads the same file again; a comparison retry asks its owner", async () => {
    const app = await openUnit("multi-file-diff-entry");
    await app.waitFor(`${target("local-error", "error")} >> text:Git read failed`);
    const read = `${prefix("local-error")}:read:src/local-error.ts:patch:false`;
    expect(probeCount(app, read)).toBe(1);
    expect(app.accessibility(target("local-error", "retry"))).toMatchObject({ role: "button", name: "Retry" });
    await app.press(target("local-error", "retry"));
    await app.waitUntil(() => probeCount(app, read) === 2);
    await app.press(target("comparison-error", "retry"));
    await app.waitUntil(() => probeCount(app, `${prefix("comparison-error")}:retry`) === 1);
    expect(probeCount(app, `${prefix("comparison-error")}:read:src/comparison-error.ts:patch:false`)).toBe(0);
    expect(app.count(target("untracked", "retry"))).toBe(0);
    expect(app.count(target("path-missing", "retry"))).toBe(1);
  });

  test("a conflicted file is read without hunk actions, as React hides them", async () => {
    const app = await openUnit("multi-file-diff-entry", {}, { conflict: "1" });
    await app.waitUntil(() => probeCount(app, `${prefix("hunk-working")}:hunk-eligible:true`) === 1);
    await app.waitUntil(() => probeCount(app, `${prefix("hunk-conflicted")}:read:src/hunk-conflicted.ts:patch:false`) === 1);
    expect(probeCount(app, `${prefix("hunk-conflicted")}:hunk-eligible:false`)).toBe(1);
    expect(probeCount(app, `${prefix("hunk-conflicted")}:hunk-eligible:true`)).toBe(0);
    expect(app.count(target("hunk-conflicted", "hunk-0"))).toBe(0);
  });

  test("the editor action arms on hover, does not select the file, and stays disabled while opening", async () => {
    const app = await openUnit("multi-file-diff-entry");
    await app.hover(target("desktop-actions", "header"));
    const editor = target("desktop-actions", "editor");
    expect(app.accessibility(editor)?.role).toBe("button");
    await app.press(editor);
    await app.waitUntil(() => probeCount(app, `${prefix("desktop-actions")}:editor:src/desktop-actions.ts:none`) === 1);
    expect(app.accessibility(target("desktop-actions", "header"))?.expanded).toBe(false);
    expect(probeCount(app, `${prefix("desktop-actions")}:selected:src/desktop-actions.ts`)).toBe(0);
    expect(app.accessibility(target("editor-opening", "editor"))?.disabled).toBe(true);
  });
});
