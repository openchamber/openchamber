import { expectReactBox } from "../helpers/react-box";
import { describe, expect, open, test } from "nsh/test";

import { openUnit } from "../helpers/open-unit";
import { TIER_LIT, TIER_OPACITY, TIER_REST } from "../../src/ui/openchamber-logo/openchamber-logo.art";
import reactDark from "../../units/openchamber-logo/react.dark.layout.json";
import reactLight from "../../units/openchamber-logo/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

function tiers(app: Awaited<ReturnType<typeof openUnit>>) {
  return [0, 1, 2].map((index) => Math.round((app.viewStyle(`id:logo-default-art-tier-${index}`)?.opacity ?? -1) * 1000) / 1000);
}

function litPattern(lit: number) {
  return [0, 1, 2].map((index) => (index === lit ? TIER_LIT[index] : TIER_REST[index]));
}

describe("OpenChamberLogo", () => {
  test("is an image named OpenChamber logo", async () => {
    const app = await openUnit("openchamber-logo");
    const node = app.accessibility("id:logo-default-art");
    expect(node?.role).toBe("image");
    expect(node?.name).toBe("OpenChamber logo");
  });

  test("a still logo shows its tiers at their resting opacity", async () => {
    const app = await openUnit("openchamber-logo", { clock: {} });
    expect(tiers(app)).toEqual([...TIER_OPACITY]);
    await app.wait(3000);
    expect(tiers(app)).toEqual([...TIER_OPACITY]);
  });

  test("a loading logo lights one tier at a time, outer to core, once a second", async () => {
    const animated = await open("../../harness/Harness.tsx", {
      platform: "macos",
      width: 1280,
      height: 800,
      clock: {},
      host: { params: { unit: "openchamber-logo", animated: "1" } },
    });
    const opacities = tiers(animated);
    const first = opacities.findIndex((opacity, index) => opacity !== TIER_REST[index]);
    expect(opacities).toEqual(litPattern(first));
    for (let step = 1; step <= 3; step += 1) {
      await animated.wait(1000);
      expect(tiers(animated)).toEqual(litPattern((first + step) % 3));
    }
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every size has the React box (${scheme})`, async () => {
      const app = await openUnit("openchamber-logo", { colorScheme: scheme });
      for (const node of reference[scheme].nodes) {
        const layout = app.layout(`id:${node.testID}`);
        expectReactBox({ id: node.testID, width: layout?.width, height: layout?.height }, {
          id: node.testID,
          width: node.bounds.width,
          height: node.bounds.height,
        });
      }
    });
  }
});
