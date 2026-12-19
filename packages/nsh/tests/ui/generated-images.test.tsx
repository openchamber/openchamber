import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { GENERATED_IMAGES_DIRECTORY } from "../../harness/fixtures/generated-images";
import { generatedImagesStates } from "../../src/ui/generated-images.states";
import reactDark from "../../units/generated-images/react.dark.layout.json";
import reactLight from "../../units/generated-images/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "generated-images";
const states = [...generatedImagesStates];
const IMAGE = "/workspace/openchamber/.opencode/images/fox-in-the-snow.png";
const SECOND = "/workspace/openchamber/.opencode/images/fox-at-night.png";
const WINDOWS = "C:\\Users\\you\\Pictures\\fox.png";
const SPACES = "/workspace/openchamber/.opencode/images/fox in the snow.png";

const download = (state: string, path: string) => `${state}:download:${path}:${GENERATED_IMAGES_DIRECTORY}:ses_images:msg_images`;

describe("GeneratedImages", () => {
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

  test("React's reference drew every state and every path", () => {
    for (const { id } of states) expect({ id, shown: reactLight.nodes.some((node: { testID: string | null }) => node.testID === id) }).toEqual({ id, shown: true });
    expect(reactLight.nodes.some((node: { testID: string | null }) => node.testID === "generated-images-two-image-1")).toBe(true);
    expect(reactLight.nodes.some((node: { testID: string | null }) => node.testID === "generated-images-windows-image-0")).toBe(true);
  });

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("each path is one image with its own named download button", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:generated-images-two-image-0")).toBe(1);
    expect(app.count("id:generated-images-two-image-1")).toBe(1);
    expect(app.count("id:generated-images-empty-image-0")).toBe(0);
    expect(app.count("id:generated-images-windows-image-0")).toBe(1);
    expect(app.count("id:generated-images-spaces-image-0")).toBe(1);
    expect(app.count("id:generated-images-long-name-image-0")).toBe(1);
    expect(app.accessibility("id:generated-images-one-image-0-download")).toMatchObject({ role: "button", name: "Download image" });
    expect(app.enabled("id:generated-images-one-image-0-download")).toBe(true);
  });

  test("the download bar shows on hover", async () => {
    const app = await openUnit(UNIT);
    expect(app.viewStyle("id:generated-images-one-image-0-toolbar")?.opacity).toBe(0);
    await app.hover("id:generated-images-one-image-0");
    await app.waitUntil(() => app.viewStyle("id:generated-images-one-image-0-toolbar")?.opacity === 1);
  });

  test("Tab reaches the download button, shows its bar, and Return or Space saves once", async () => {
    const app = await openUnit(UNIT);
    expect(app.viewStyle("id:generated-images-one-image-0-toolbar")?.opacity).toBe(0);
    await app.keyboard.press("tab");
    await app.waitUntil(() => app.viewStyle("id:generated-images-one-image-0-toolbar")?.opacity === 1);
    await app.keyboard.press("return");
    await app.waitUntil(() => probeCount(app, download("generated-images-one", IMAGE)) === 1);
    await app.keyboard.press("space");
    await app.waitUntil(() => probeCount(app, download("generated-images-one", IMAGE)) === 2);
  });

  test("a press saves the image of its own path, once, with the message it came from", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:generated-images-one-image-0-download");
    await app.waitUntil(() => probeCount(app, download("generated-images-one", IMAGE)) === 1);
    await app.press("id:generated-images-two-image-1-download");
    await app.waitUntil(() => probeCount(app, download("generated-images-two", SECOND)) === 1);
    await app.press("id:generated-images-windows-image-0-download");
    await app.waitUntil(() => probeCount(app, download("generated-images-windows", WINDOWS)) === 1);
    await app.press("id:generated-images-spaces-image-0-download");
    await app.waitUntil(() => probeCount(app, download("generated-images-spaces", SPACES)) === 1);
    expect(probeCount(app, download("generated-images-two", IMAGE))).toBe(0);
  });

  test("a failed download says so", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:generated-images-two-image-0-download");
    await app.waitUntil(() => app.texts().includes("Could not save the image."));
    expect(probeCount(app, download("generated-images-two", IMAGE))).toBe(1);
  });
});
