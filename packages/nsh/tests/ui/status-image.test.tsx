import { describe, expect, open, test } from "nsh/test";

import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/status-image/react.dark.layout.json";
import reactLight from "../../units/status-image/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };
const BROKEN = "http://127.0.0.1:9/*";

describe("StatusImage", () => {
  test("changing the source after failure mounts the replacement image", async () => {
    const app = await open("../../harness/Harness.tsx", {
      platform: "macos",
      host: { params: { unit: "status-image", replaceSource: true } },
    });
    await app.failImages(BROKEN);
    expect(app.shows("id:replacement-failed")).toBe(true);
    await app.press("text:Replace image");
    expect(app.count("id:replacement-img")).toBe(1);
    expect(app.count("id:replacement-failed")).toBe(0);
  });

  test("a thumbnail that failed shows the image icon, named for screen readers", async () => {
    const app = await openUnit("status-image");
    await app.failImages(BROKEN);
    const failed = app.accessibility("id:image-thumb-failed-failed");
    expect(failed?.role).toBe("image");
    expect(failed?.name).toBe("Image couldn't load");
  });

  test("a large image loading says so after 200 ms; failed, it says so and offers Retry", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "macos", width: 1280, height: 800, clock: {}, host: { params: { unit: "status-image" } } });
    expect(app.accessibility("label:Loading image")?.role).toBe("progressbar");
    expect(app.texts()).not.toContain("Loading image");
    await app.clock?.runFor(250);
    expect(app.texts()).toContain("Loading image");
    await app.failImages(BROKEN);
    expect(app.texts()).toContain("Image couldn't load");
    expect(app.accessibility("id:image-large-failed-retry")?.role).toBe("button");
    expect(app.accessibility("id:image-large-failed-retry")?.name).toBe("Retry");
    await app.press("id:image-large-failed-retry");
  });

  test("a loading thumbnail dims its placeholder every other second", async () => {
    const app = await open("../../harness/Harness.tsx", { platform: "macos", width: 1280, height: 800, clock: {}, host: { params: { unit: "status-image" } } });
    expect(app.texts()).not.toContain("Image couldn't load");
    const opacity = () => Math.round((app.viewStyle("id:image-thumb-ready-placeholder")?.opacity ?? 0) * 10) / 10;
    expect(opacity()).toBe(1);
    await app.clock?.runFor(1500);
    expect(opacity()).toBe(0.4);
    await app.clock?.runFor(1000);
    expect(opacity()).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`failed states have the React boxes (${scheme})`, async () => {
      const app = await openUnit("status-image", { colorScheme: scheme });
      await app.failImages(BROKEN);
      expectReferenceBoxes(app, reference[scheme], ["image-thumb-ready-img"]);
    });
  }
});
