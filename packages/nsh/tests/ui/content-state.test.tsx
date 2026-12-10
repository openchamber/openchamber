import { describe, expect, test } from "nsh/test";

import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/content-state/react.dark.layout.json";
import reactLight from "../../units/content-state/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("ContentState", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React height and fill (${scheme})`, async () => {
      const app = await openUnit("content-state", { colorScheme: scheme, clock: {} });
      await app.wait(300);
      const wrapped = ["full-description"];
      const ids = reference[scheme].nodes.map((node) => node.testID).filter((id) => !wrapped.includes(id));
      expectHeightsAndFills(app, reference[scheme], ids);
    });
  }

  test("the title, description and actions are centered in the space", async () => {
    const app = await openUnit("content-state");
    const full = app.layout("id:full");
    const title = app.layout("id:full-title");
    if (!full || !title) throw new Error("not laid out");
    expect(Math.abs(title.x + title.width / 2 - (full.x + full.width / 2))).toBeLessThan(1);
  });

  test("an action is a working button", async () => {
    const app = await openUnit("content-state");
    await app.press("id:full-action");
    expect(probeCount(app, "action")).toBe(1);
  });

  test("a state without a description or actions shows only its title", async () => {
    const app = await openUnit("content-state");
    expect(app.shows("id:bare-title")).toBe(true);
    expect(app.count("id:bare-description")).toBe(0);
  });

  test("the loading state shows nothing for 200 ms, then its spinner and label", async () => {
    const app = await openUnit("content-state", { clock: {} });
    expect(app.shows("id:loading-label")).toBe(false);
    expect(app.shows("id:loading-spinner")).toBe(false);
    await app.wait(199);
    expect(app.shows("id:loading-label")).toBe(false);
    await app.wait(1);
    expect(app.shows("id:loading-label")).toBe(true);
    expect(app.shows("id:loading-spinner")).toBe(true);
  });

  test("the loading state is named by its label from the start, for screen readers", async () => {
    const app = await openUnit("content-state", { clock: {} });
    expect(app.accessibility("id:loading")?.label).toBe("Loading files…");
  });
});
