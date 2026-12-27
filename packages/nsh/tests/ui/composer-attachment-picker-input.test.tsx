import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { composerAttachmentPickerInputStates } from "../../src/ui/composer-attachment-picker-input.states";
import reactDark from "../../units/composer-attachment-picker-input/react.dark.layout.json";
import reactLight from "../../units/composer-attachment-picker-input/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "composer-attachment-picker-input";
const base = `${unit}-base`;
const camera = `${unit}-camera`;
const disabled = `${unit}-disabled`;
const replacement = `${unit}-replacement-draft`;
const callback = `${unit}-callback-ref`;

const firstFile = { name: "notes.txt", type: "text/plain", data: new TextEncoder().encode("notes") };
const photo = {
  name: "photo.png",
  type: "image/png",
  data: Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=="), (char) => char.charCodeAt(0)),
};

function deliveredFile(id: string, file: typeof firstFile) {
  return `${id}:${file.name}:${file.type}:${file.data.join(",")}`;
}

async function openPicker(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitFor(`id:${base}`);
  return app;
}

describe("AttachmentPickerInput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openPicker(scheme);
      for (const id of composerAttachmentPickerInputStates.flatMap((state) => [state.id, `${state.id}-frame`])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing reference for ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openPicker();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("only the launcher is accessible in each frame", async () => {
    const app = await openPicker();
    for (const state of composerAttachmentPickerInputStates) {
      const button = app.accessibility(`id:${state.id}`);
      const label = state.longLabel ? "Suelta archivos aquí para adjuntar" : state.props.camera ? "Hacer una foto" : "Adjuntar archivos";
      expect(button?.role).toBe("button");
      expect(button?.name).toBe(label);
      expect(Boolean(button?.disabled)).toBe(Boolean(state.disabled));
    }
    expect(app.accessibility("role:textbox")).toBeNull();
  });

  test("a press opens a multi-file picker once and delivers the selected files in order", async () => {
    const app = await openPicker();
    if (!headless(app)) return;
    app.onPick(() => [firstFile, photo]);
    await app.press(`id:${base}`);
    await app.waitUntil(() => probeCount(app, deliveredFile(base, photo)) === 1);
    expect(app.picks()).toHaveLength(1);
    expect(app.picks()[0]).toMatchObject({ kind: "files", multiple: true, capture: false, filters: [], maxSize: 20 * 1024 * 1024 });
    expect(probeCount(app, `${base}:press`)).toBe(1);
    expect(probeCount(app, `${base}:onChange`)).toBe(1);
    expect(probeCount(app, `${base}:files:notes.txt,photo.png`)).toBe(1);
    expect(probeCount(app, deliveredFile(base, firstFile))).toBe(1);
  });

  test("disabled launchers do nothing and cancellation emits no change", async () => {
    const app = await openPicker();
    if (!headless(app)) return;
    app.onPick(() => null);
    await expect(app.press(`id:${disabled}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.picks()).toHaveLength(0);
    expect(probeCount(app, `${disabled}:press`)).toBe(0);
    await app.press(`id:${base}`);
    expect(app.picks()).toHaveLength(1);
    expect(probeCount(app, `${base}:onChange`)).toBe(0);
  });

  test("Tab reaches the next launcher and Enter activates the single-image picker once", async () => {
    const app = await openPicker();
    if (!headless(app)) return;
    app.onPick(() => [photo]);
    await app.keyboard.press("tab");
    await app.waitUntil(() => probeCount(app, `${base}:focus`) === 1);
    await app.keyboard.press("tab");
    await app.waitUntil(() => probeCount(app, `${camera}:focus`) === 1);
    await app.keyboard.press("enter");
    await app.waitUntil(() => probeCount(app, deliveredFile(camera, photo)) === 1);
    expect(app.picks()).toHaveLength(1);
    expect(app.picks()[0]).toMatchObject({ kind: "images", multiple: false, format: "current", capture: true });
    expect(probeCount(app, `${camera}:press`)).toBe(1);
    expect(probeCount(app, `${camera}:onChange`)).toBe(1);
  });

  test("a late photo cannot attach to a replacement draft in the same slot", async () => {
    const app = await openPicker();
    if (!headless(app)) return;
    app.onPick(() => [photo]);
    await app.press(`id:${replacement}`);
    expect(app.picks()).toHaveLength(1);
    expect(probeCount(app, `${replacement}:onChange`)).toBe(0);
    await app.press(`id:${replacement}`);
    await app.waitUntil(() => probeCount(app, deliveredFile(replacement, photo)) === 1);
    expect(app.picks()).toHaveLength(2);
    expect(probeCount(app, `${replacement}:onChange`)).toBe(1);
    expect(probeCount(app, `${replacement}:files:photo.png`)).toBe(1);
  });

  test("the callback ref has the same keyboard and file contract as the object ref", async () => {
    const app = await openPicker();
    if (!headless(app)) return;
    app.onPick(() => [firstFile]);
    for (let index = 0; index < 4; index++) await app.keyboard.press("tab");
    await app.waitUntil(() => probeCount(app, `${callback}:focus`) === 1);
    await app.keyboard.press("space");
    await app.waitUntil(() => probeCount(app, deliveredFile(callback, firstFile)) === 1);
    expect(app.picks()).toHaveLength(1);
    expect(probeCount(app, `${callback}:files:notes.txt`)).toBe(1);
  });

  test("an unread oversized file keeps its name, type and size alongside accepted files", async () => {
    const app = await openPicker();
    if (!headless(app)) return;
    const large = { name: "large.txt", type: "text/plain", data: new Uint8Array(20 * 1024 * 1024 + 1) };
    app.onPick(() => [large, firstFile]);
    await app.press(`id:${base}`);
    await app.waitUntil(() => probeCount(app, deliveredFile(base, firstFile)) === 1);
    expect(probeCount(app, `${base}:files:notes.txt`)).toBe(1);
    expect(probeCount(app, `${base}:oversized:large.txt:text/plain:${large.data.byteLength}`)).toBe(1);
  });
});
