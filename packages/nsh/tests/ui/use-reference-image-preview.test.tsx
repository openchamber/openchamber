import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { imageGalleryAt } from "../../src/ui/use-reference-image-preview";
import type { ReferencePreviewImage } from "../../src/ui/use-reference-image-preview";
import { referencePreviewImageId, referencePreviewState, referencePreviewUnit } from "../../src/ui/use-reference-image-preview.states";
import interactions from "../../units/use-reference-image-preview/interactions.json";
import reactDark from "../../units/use-reference-image-preview/react.dark.layout.json";
import reactLight from "../../units/use-reference-image-preview/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import type { App } from "nsh/test";

const fixtureID = (part: string) => `id:${referencePreviewImageId(part)}`;
const closeButton = "role:button[Close image preview]";
const previousButton = "role:button[Previous image]";
const nextButton = "role:button[Next image]";
const loaded = { alt: " Before ", src: "before.png", inMarkdown: true, complete: true, naturalWidth: 1920 };
const after = { ...loaded, src: "fallback.png", currentSrc: "after.png", alt: " " };
const excluded: ReferencePreviewImage[] = [
  { ...loaded, inMarkdown: false },
  { ...loaded, linked: true },
  { ...loaded, complete: false },
  { ...loaded, naturalWidth: 0 },
  { ...loaded, ariaHidden: true },
];
const images = [...excluded, loaded, after];

type ComparisonNode = { testID?: string | null; bounds: { height: number }; background: string | null };

async function play(app: App, interaction: (typeof interactions)[number]) {
  for (const step of interaction.steps) {
    if (step.press !== undefined) await app.press(`id:${step.press}`);
    if (step.waitFor !== undefined) await app.waitFor(`id:${step.waitFor}`);
    if (step.key !== undefined) await app.keyboard.press(step.key.toLowerCase().replace(/^arrow/, ""));
  }
}

describe("useReferenceImagePreview", () => {
  test("starts at the clicked picture and includes only drawn Markdown pictures in scope order", () => {
    expect(imageGalleryAt(after, images)).toEqual({
      url: "after.png",
      filename: undefined,
      index: 1,
      gallery: [{ url: "before.png", filename: "Before" }, { url: "after.png", filename: undefined }],
    });
    const sameUrl = { ...loaded, alt: "Later occurrence" };
    expect(imageGalleryAt(sameUrl, [loaded, sameUrl])?.index).toBe(1);
  });

  test("leaves links, incomplete and broken images, decorative images and other targets alone", () => {
    for (const image of excluded) expect(imageGalleryAt(image, images)).toBeNull();
    expect(imageGalleryAt(null, images)).toBeNull();
    expect(imageGalleryAt({ ...loaded }, images)).toBeNull();
    expect(imageGalleryAt(loaded, [])).toBeNull();
  });

  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's fixture heights, fills and texts in ${scheme}`, async () => {
      const app = await openUnit(referencePreviewUnit, { colorScheme: scheme });
      const state = referencePreviewState("base");
      for (const id of ["frame", ...state.pictures.map(({ name }) => name)]) {
        const testID = referencePreviewImageId(id);
        const expected = react.nodes.find((node: ComparisonNode) => node.testID === testID);
        if (!expected) throw new Error(`React did not draw ${testID}`);
        expect(app.count(`id:${testID}`)).toBe(1);
        expectReactBox({ id: testID, height: app.layout(`id:${testID}`)?.height }, { id: testID, height: expected.bounds.height });
        expectReactBox({ id: testID, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
          id: testID, fill: expected.background,
        });
      }
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(referencePreviewUnit, { reducedMotion: true }, { state: interaction.from });
      await play(app, interaction);

      switch (interaction.id) {
        case referencePreviewImageId("press"):
          await app.waitFor("text:After");
          expect(probeCount(app, "open:after")).toBe(1);
          for (const selector of [closeButton, previousButton, nextButton]) {
            expect(app.accessibility(selector)?.role).toBe("button");
          }
          expect(app.count("role:image[After]")).toBe(app.count(`${fixtureID("frame")} >> role:image[After]`) + 1);
          break;
        case referencePreviewImageId("escape"):
          await app.waitUntil(() => !app.shows(fixtureID("viewer-ready")) && !app.shows(closeButton));
          expect(probeCount(app, "reference-dismissed")).toBe(0);
          expect(probeCount(app, "open:after")).toBe(1);
          await app.keyboard.press("escape");
          await app.waitUntil(() => probeCount(app, "reference-dismissed") === 1);
          expect(app.shows(fixtureID("frame"))).toBe(false);
          break;
        case referencePreviewImageId("next"):
          expect(app.shows("text:After")).toBe(true);
          await app.keyboard.press("left");
          await app.waitFor("text:Before");
          await app.keyboard.press("right");
          await app.waitFor("text:After");
          expect(probeCount(app, "open:after")).toBe(1);
          break;
        case referencePreviewImageId("next-rtl"):
          await app.waitFor("text:تفصيل");
          break;
        case referencePreviewImageId("follow-link"):
          expect(app.accessibility(fixtureID("badge"))?.role).toBe("link");
          expect(app.accessibility(fixtureID("badge"))?.name).toBe("CI");
          expect(probeCount(app, "reference-link")).toBe(1);
          expect(app.shows(fixtureID("viewer-ready"))).toBe(false);
          break;
        case referencePreviewImageId("ignore-broken"):
          expect(app.shows(fixtureID("viewer-ready"))).toBe(false);
          expect(probeCount(app, "open:broken")).toBe(0);
          break;
        case referencePreviewImageId("picture-now-ready"):
          expect(probeCount(app, "open:before")).toBe(1);
          expect(app.count("role:image[Before]")).toBe(app.count(`${fixtureID("frame")} >> role:image[Before]`) + 1);
          expect(app.shows(previousButton)).toBe(false);
          expect(app.shows(nextButton)).toBe(false);
          break;
      }
    });
  }

  test("the gallery buttons advance once and closing allows another picture to be opened", async () => {
    const app = await openUnit(referencePreviewUnit, { reducedMotion: true });
    expect(app.accessibility(fixtureID("before"))?.role).toBe("image");
    expect(app.accessibility(fixtureID("before"))?.name).toBe("Before");
    await app.press(fixtureID("before"));
    await app.waitFor(nextButton);
    await app.press(nextButton);
    await app.waitFor("text:After");
    await app.press(previousButton);
    await app.waitFor("text:Before");
    await app.press(closeButton);
    await app.waitUntil(() => !app.shows(closeButton));
    await app.press(fixtureID("after"));
    await app.waitFor("text:After");
    expect(probeCount(app, "open:before")).toBe(1);
    expect(probeCount(app, "open:after")).toBe(1);
    expect(probeCount(app, "reference-dismissed")).toBe(0);
  });

  test("an image without pixels cannot open until its source loads", async () => {
    const app = await openUnit(referencePreviewUnit, {}, { state: "pending" });
    await app.press(fixtureID("before"));
    expect(app.count(fixtureID("viewer-ready"))).toBe(0);
    expect(probeCount(app, "open:before")).toBe(0);
    await app.press(fixtureID("load-picture"));
    await app.waitFor(fixtureID("picture-loaded"));
    await app.press(fixtureID("before"));
    await app.waitFor(fixtureID("viewer-ready"));
    expect(probeCount(app, "open:before")).toBe(1);
  });

  test("a single image has a close button and no gallery arrows", async () => {
    const app = await openUnit(referencePreviewUnit, { reducedMotion: true }, { state: "single" });
    await app.waitFor(closeButton);
    expect(app.shows(previousButton)).toBe(false);
    expect(app.shows(nextButton)).toBe(false);
    await app.keyboard.press("right");
    expect(app.shows("text:Before")).toBe(true);
  });

  test("a picture without a name still has a close control", async () => {
    const app = await openUnit(referencePreviewUnit, { reducedMotion: true }, { state: "untitled" });
    await app.waitFor(closeButton);
    await app.press(closeButton);
    await app.waitUntil(() => !app.shows(fixtureID("viewer-ready")));
  });

  test("the mobile variant keeps close available in a narrow viewport with a long title", async () => {
    const app = await openUnit(referencePreviewUnit, { width: 390, reducedMotion: true }, { state: "narrow" });
    await app.waitFor(closeButton);
    expect(app.layout(fixtureID("frame"))?.width).toBe(referencePreviewState("narrow").width);
    await app.press(closeButton);
    await app.waitUntil(() => !app.shows(fixtureID("viewer-ready")));
  });
});
