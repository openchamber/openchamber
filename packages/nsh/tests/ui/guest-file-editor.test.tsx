import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { guestFileEditorStates } from "../../src/ui/guest-file-editor.states";
import reactDark from "../../units/guest-file-editor/react.dark.layout.json";
import reactLight from "../../units/guest-file-editor/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "guest-file-editor";
const states = [...guestFileEditorStates];

describe("GuestFileEditor", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await app.waitFor("id:guest-file-editor-loading-label");
      for (const { id, bytes } of states) {
        const frame = `${id}-frame`;
        if (!react.nodes.some((node: { testID: string | null }) => node.testID === frame)) throw new Error(`Missing React frame for ${id}`);
        expect(app.count(`id:${frame}`)).toBe(1);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (bytes === null || bytes === "small") {
          expect(expected).toBeUndefined();
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        if (!expected) throw new Error(`Missing React loading state for ${id}`);
        const label = `${id}-label`;
        await app.waitFor(`id:${label}`);
        if (!react.nodes.some((node: { testID: string | null }) => node.testID === label)) throw new Error(`Missing React loading label for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expect(app.count(`id:${label}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    await app.waitFor("id:guest-file-editor-loading-label");
    const label = reactLight.nodes.find((node: { testID: string | null }) => node.testID === "guest-file-editor-loading-label");
    if (!label?.text) throw new Error("Missing React loading text");
    expect(app.texts()).toContain(label.text);
  });

  test("a binary file waits for its bytes with the loading state", async () => {
    const app = await openUnit(UNIT);
    await app.waitFor("id:guest-file-editor-loading-label");
    expect(app.accessibility("id:guest-file-editor-loading")?.label).toBe("Loading");
    expect(probeCount(app, "guest-file-editor-loading:onTooLarge") + probeCount(app, "guest-file-editor-loading:onLoadFailed")).toBe(0);
  });

  test("bytes over the limit say so once and never open the editor", async () => {
    const app = await openUnit(UNIT);
    await app.waitUntil(() => probeCount(app, "guest-file-editor-too-large:onTooLarge") === 1);
    await app.waitFor("id:guest-file-editor-too-large-label");
    expect(probeCount(app, "guest-file-editor-too-large:onLoadFailed")).toBe(0);
  });

  test("a failed read says so once", async () => {
    const app = await openUnit(UNIT);
    await app.waitUntil(() => probeCount(app, "guest-file-editor-failed:onLoadFailed") === 1);
    expect(probeCount(app, "guest-file-editor-failed:onTooLarge")).toBe(0);
  });

  test("text and loaded bytes leave the file loading state before catalog readiness", async () => {
    const app = await openUnit(UNIT);
    await app.waitFor("id:guest-file-editor-loading-label");
    for (const id of ["guest-file-editor-text", "guest-file-editor-read-only", "guest-file-editor-binary"]) {
      expect({ id, loading: app.count(`id:${id}-label`) }).toEqual({ id, loading: 0 });
    }
  });

  test("reading changes before the editor is there fails with the editor's name, and saving clears the dirty flag", async () => {
    const app = await openUnit(UNIT);
    await app.waitUntil(() => probeCount(app, "guest-file-editor-loading:read:Couldn't get your changes from Canvas. Try again.") === 1);
    expect(probeCount(app, "guest-file-editor-loading:onDirtyChange:false")).toBe(1);
  });
});
