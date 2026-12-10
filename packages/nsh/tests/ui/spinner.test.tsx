import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";
import { open } from "nsh/test";

import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/spinner/react.dark.layout.json";
import reactLight from "../../units/spinner/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

function opacities(app: App, id: string): number[] {
  return Array.from({ length: 8 }, (_, bar) => Math.round((app.viewStyle(`id:${id}-bar-${bar}`)?.opacity ?? -1) * 100) / 100);
}

function openRunning(): Promise<App> {
  return open("../../harness/Harness.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
    clock: {},
    host: { params: { unit: "spinner", running: true, bars: true } },
  });
}

describe("Spinner", () => {
  test("a paused clock shows the first bar lit and the tail fading behind it", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "macos", host: { params: { unit: "spinner", bars: true } } });
    expect(opacities(app, "spinner-default")).toEqual([1, 0.22, 0.26, 0.32, 0.4, 0.52, 0.66, 0.82]);
  });

  test("steps one bar every 250 ms on the shared clock, four times a second", async () => {
    const app = await openRunning();
    const start = opacities(app, "spinner-default");
    await app.clock?.runFor(250);
    const next = opacities(app, "spinner-default");
    expect(next).not.toEqual(start);
    expect(next.indexOf(1)).toBe((start.indexOf(1) + 1) % 8);
    expect(opacities(app, "spinner-large")).toEqual(next);
  });

  test("a paused clock does not step", async () => {
    const app = await open("../../harness/Harness.tsx", {
      platform: "macos",
      clock: {},
      host: { params: { unit: "spinner", bars: true } },
    });
    const start = opacities(app, "spinner-default");
    await app.clock?.runFor(1000);
    expect(opacities(app, "spinner-default")).toEqual(start);
  });

  test("a labelled spinner is an image named by its label", async () => {
    const app = await openUnit("spinner");
    expect(app.accessibility("id:spinner-default")?.role).toBe("image");
    expect(app.accessibility("id:spinner-default")?.name).toBe("Loading");
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every size matches React (${scheme})`, async () => {
      const app = await openUnit("spinner", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
      for (const node of reference[scheme].nodes) {
        expect({ id: node.testID, width: app.layout(`id:${node.testID}`)?.width }).toEqual({ id: node.testID, width: node.bounds.width });
      }
    });
  }
});
