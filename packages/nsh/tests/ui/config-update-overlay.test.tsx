import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { configUpdateOverlayStates } from "../../src/ui/config-update-overlay.states";
import reactDark from "../../units/config-update-overlay/react.dark.layout.json";
import reactLight from "../../units/config-update-overlay/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const base = "id:config-update-overlay-base";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string | null;
};

function canvasChannels(fill: string | null | undefined) {
  if (!fill || !/^#[\da-f]{8}$/i.test(fill)) throw new Error(`Expected an RGBA fill, got ${fill}`);
  const alpha = Number.parseInt(fill.slice(7, 9), 16);
  return [alpha, ...[1, 3, 5].map((start) => Math.round(Number.parseInt(fill.slice(start, start + 2), 16) * alpha / 255))];
}

describe("ConfigUpdateOverlay", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("config-update-overlay", { colorScheme: scheme });
      for (const { id, width, height, isUpdating } of configUpdateOverlayStates) {
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        const frame = app.layout(`id:${id}-frame`);
        expect(frame?.height).toBe(height);
        expect(Boolean(expected)).toBe(isUpdating);
        if (!isUpdating) {
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        expect(app.count(`id:${id}`)).toBe(1);
        const overlay = app.layout(`id:${id}`);
        expectReactBox({ id: expected?.testID, height: overlay?.height }, { id: expected?.testID, height: expected?.bounds.height });
        expect({ x: overlay?.x, y: overlay?.y, width: overlay?.width }).toEqual({ x: frame?.x, y: frame?.y, width });
        expect(canvasChannels(app.viewStyle(`id:${id}`)?.backgroundColor)).toEqual(canvasChannels(expected?.background));
      }
    });
  }

  test("shows no update message and exposes a centered, localized image", async () => {
    const app = await openUnit("config-update-overlay");
    const texts = reactLight.nodes.flatMap((node: ReferenceNode) => node.text ? [node.text] : []);
    expect(texts).toEqual([]);
    expect(app.texts()).toEqual(texts);
    for (const { id, isUpdating } of configUpdateOverlayStates) {
      if (!isUpdating) continue;
      const image = `id:${id} >> role:image`;
      await app.waitUntil(() => app.count(`id:${id} >> label:شعار OpenChamber`) === 1);
      expect(app.accessibility(image)?.role).toBe("image");
      expect(app.count(`id:${id} >> role:button`)).toBe(0);
      const overlay = app.layout(`id:${id}`);
      const logo = app.layout(image);
      if (!overlay || !logo) throw new Error(`Missing overlay or logo in ${id}`);
      expect(logo.width).toBe(80);
      expect(logo.height).toBe(80);
      expect(logo.x - overlay.x).toBe((overlay.width - logo.width) / 2);
      expect(logo.y - overlay.y).toBe((overlay.height - logo.height) / 2);
    }
  });

  test("shows the overlay from the first start until the last update finishes", async () => {
    const app = await openUnit("config-update-overlay", {}, { state: "config-update-overlay-idle" });
    expect(app.count(base)).toBe(0);
    await app.keyboard.press("f9");
    await app.waitUntil(() => app.count(base) === 1);
    await app.keyboard.press("escape");
    expect(app.count(base)).toBe(1);
    await app.keyboard.press("f9");
    await app.keyboard.press("f8");
    expect(app.count(base)).toBe(1);
    await app.keyboard.press("f8");
    await app.waitUntil(() => app.count(base) === 0);
    await app.keyboard.press("f9");
    await app.waitUntil(() => app.count(base) === 1);
  });
});
