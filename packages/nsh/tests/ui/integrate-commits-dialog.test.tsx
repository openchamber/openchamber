import { describe, expect, test } from "nsh/test";

import { INTEGRATE_FRAME } from "../../src/ui/integrate-commits-dialog.states";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/integrate-commits-dialog/react.dark.layout.json";
import reactLight from "../../units/integrate-commits-dialog/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };
const frame = { width: INTEGRATE_FRAME.width, height: INTEGRATE_FRAME.height };

describe("IntegrateCommitsDialog", () => {
  test("without a source or conflicts it says there is nothing to move", async () => {
    const app = await openUnit("integrate-commits-dialog", frame);
    expect(app.accessibility("id:integrate-title")?.name).toBe("Re-integrate commits");
    expect(app.accessibility("id:integrate-empty")?.name).toBe("No commits to move.");
    expect(app.texts()).not.toContain("→");
  });

  test("Escape asks to close, once", async () => {
    const app = await openUnit("integrate-commits-dialog", frame);
    await app.keyboard.press("escape");
    expect(probeCount(app, "integrate:open:false")).toBe(1);
    expect(probeCount(app, "integrate:refresh")).toBe(0);
  });

  test("the close button asks to close", async () => {
    const app = await openUnit("integrate-commits-dialog", frame);
    await app.press("label:Close");
    expect(probeCount(app, "integrate:open:false")).toBe(1);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`the dialog has React's heights and fills (${scheme})`, async () => {
      const app = await openUnit("integrate-commits-dialog", { ...frame, colorScheme: scheme });
      expectHeightsAndFills(app, reference[scheme], ["integrate", "integrate-header", "integrate-empty"]);
    });
  }

  test("a source shows its route and the section with the planned commits", async () => {
    const app = await openUnit("integrate-commits-dialog", frame, { state: "source" });
    expect(app.texts()).toContain("feature → main");
    await app.waitFor("id:integrate-section");
    expect(probeCount(app, "integrate:plan:feature")).toBe(1);
    await app.waitUntil(() => app.texts().includes("Fix the branch order"));
    expect(app.count("id:integrate-empty")).toBe(0);
  });

  test("open and settled conflicts each get a card, and settling one refreshes the dialog's owner", async () => {
    const app = await openUnit("integrate-commits-dialog", frame, { state: "conflicts" });
    expect(app.shows("id:integrate-conflict-integrate-open")).toBe(true);
    expect(app.shows("id:integrate-conflict-integrate-settled")).toBe(true);
    expect(app.count("id:integrate-section")).toBe(0);
    expect(app.count("id:integrate-empty")).toBe(0);
    await app.press("id:integrate-conflict-integrate-settled-continue");
    await app.waitUntil(() => probeCount(app, "integrate:refresh") === 1);
    expect(probeCount(app, "integrate:continue:/work/integrate-settled")).toBe(1);
    expect(probeCount(app, "integrate:reload")).toBe(1);
  });

  test("closed, the dialog draws nothing", async () => {
    const app = await openUnit("integrate-commits-dialog", frame, { state: "closed" });
    expect(app.count("id:integrate")).toBe(0);
    expect(app.count("id:integrate-title")).toBe(0);
  });
});

