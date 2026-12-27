import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { imageArtifactStates } from "../../src/ui/image-artifact.states";
import reactDark from "../../units/image-artifact/react.dark.layout.json";
import reactLight from "../../units/image-artifact/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...imageArtifactStates];

describe("ImageArtifact", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("image-artifact", { colorScheme: scheme });
      await app.waitFor("id:image-artifact-base-image");
      await app.waitFor("id:image-artifact-failed-failed");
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
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("image-artifact");
    await app.waitFor("id:image-artifact-base-image");
    await app.waitFor("id:image-artifact-failed-failed");
    await app.waitFor("id:image-artifact-loading-loading-label");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a loaded image shows its size and dimensions, and fits at 100 %", async () => {
    const app = await openUnit("image-artifact");
    await app.waitFor("id:image-artifact-base-image");
    expect(app.texts().join("\n")).toContain("240 × 160 · 625 B");
    expect(app.accessibility("id:image-artifact-base-actual")?.name).toBe("Show the image at its actual size");
    expect(app.texts()).toContain("100%");
    expect(app.accessibility("id:image-artifact-base-image")?.name).toBe("chart.png");
  });

  test("the zoom buttons are disabled until the image has loaded", async () => {
    const app = await openUnit("image-artifact");
    for (const part of ["zoom-out", "actual", "zoom-in"]) {
      expect(app.accessibility(`id:image-artifact-loading-${part}`)?.disabled).toBe(true);
    }
    expect(app.accessibility("id:image-artifact-loading-fit")?.disabled).toBe(false);
  });

  test("zoom in steps the scale and fit returns to it", async () => {
    const app = await openUnit("image-artifact");
    await app.waitFor("id:image-artifact-base-image");
    await app.press("id:image-artifact-base-zoom-in");
    await app.waitUntil(() => app.texts().includes("150%"));
    expect(app.accessibility("id:image-artifact-base-fit")?.selected ?? false).toBe(false);
    await app.press("id:image-artifact-base-fit");
    await app.waitUntil(() => app.texts().includes("100%"));
  });

  test("a drag moves a zoomed image all the way with the mouse, and a fitted one not at all", async () => {
    const app = await openUnit("image-artifact");
    const image = "id:image-artifact-base-image";
    const content = "id:image-artifact-base-content";
    await app.waitFor(image);
    const top = () => app.layout(image)?.y ?? Number.NaN;
    const fitted = top();
    await app.drag(content, { y: -60 });
    expect(top()).toBe(fitted);
    for (const percent of ["150%", "200%", "300%"]) {
      await app.press("id:image-artifact-base-zoom-in");
      await app.waitUntil(() => app.texts().includes(percent));
    }
    const before = top();
    await app.drag(content, { y: -60 });
    expect(Math.round(top() - before)).toBe(-60);
    await app.drag(content, { y: 25 });
    expect(Math.round(top() - before)).toBe(-35);
  });

  test("a failed image offers a retry that calls back once", async () => {
    const app = await openUnit("image-artifact");
    await app.waitFor("id:image-artifact-failed-failed");
    expect(app.texts()).toContain("This image can't be shown");
    const retry = app.accessibility("id:image-artifact-failed-retry");
    expect({ role: retry?.role, name: retry?.name }).toEqual({ role: "button", name: "Retry" });
    await app.press("id:image-artifact-failed-retry");
    expect(probeCount(app, "retry:image-artifact-failed")).toBe(1);
  });

  test("the fullscreen toggle shows only when offered, named by its state, and toggles once", async () => {
    const app = await openUnit("image-artifact");
    expect(app.count("id:image-artifact-base-fullscreen")).toBe(0);
    expect(app.accessibility("id:image-artifact-fullscreen-fullscreen")?.name).toBe("Fullscreen");
    expect(app.accessibility("id:image-artifact-fullscreen-active-fullscreen")?.name).toBe("Exit fullscreen");
    await app.press("id:image-artifact-fullscreen-fullscreen");
    expect(probeCount(app, "fullscreen:image-artifact-fullscreen")).toBe(1);
  });

  test("the neighbor buttons are named after the neighbor and open it once", async () => {
    const app = await openUnit("image-artifact");
    expect(app.count("id:image-artifact-base-previous")).toBe(0);
    const previous = app.accessibility("id:image-artifact-neighbors-previous");
    expect({ role: previous?.role, name: previous?.name }).toEqual({ role: "button", name: "Previous image: a.png" });
    await app.press("id:image-artifact-neighbors-previous");
    await app.press("id:image-artifact-neighbors-next");
    expect(probeCount(app, "previous:image-artifact-neighbors")).toBe(1);
    expect(probeCount(app, "next:image-artifact-neighbors")).toBe(1);
  });

  test("an arrow key with the focus in the viewer steps to the neighbor, mirrored right to left", async () => {
    const app = await openUnit("image-artifact");
    await app.press("id:image-artifact-neighbors-fit");
    await app.keyboard.press("right");
    expect(probeCount(app, "next:image-artifact-neighbors")).toBe(1);
    await app.press("id:image-artifact-rtl-fit");
    await app.keyboard.press("right");
    expect(probeCount(app, "next:image-artifact-rtl")).toBe(1);
    expect(probeCount(app, "next:image-artifact-neighbors")).toBe(1);

    const arabic = await openUnit("image-artifact", {}, { locale: "ar" });
    await arabic.waitUntil(() => arabic.accessibility("id:image-artifact-rtl-previous")?.name !== "Previous image: a.png");
    await arabic.press("id:image-artifact-rtl-fit");
    await arabic.keyboard.press("right");
    expect(probeCount(arabic, "previous:image-artifact-rtl")).toBe(1);
  });
});
