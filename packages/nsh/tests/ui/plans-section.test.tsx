import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { fixturePlans, fixtureProject, plansSectionStates, progressStates } from "../../src/ui/plans-section.states";
import reactDark from "../../units/plans-section/react.dark.layout.json";
import reactLight from "../../units/plans-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("plans-section");

describe("PlansSection", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the React section and progress boxes in ${scheme}`, async () => {
      const app = await openUnit("plans-section", { colorScheme: scheme });
      for (const { id } of [...plansSectionStates, ...progressStates]) {
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React reference for ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, height: expected.bounds.height, fill: expected.background });
      }
    });
  }

  test("distinguishes an empty list, no matches, and matched shared plans", async () => {
    const app = await open();
    expect(app.accessibility("id:plans-empty-empty")?.name).toBe("No saved plans yet.");
    expect(app.shows("id:plans-no-results-empty")).toBe(true);
    expect(app.texts().some((text) => text.includes("zzzz-no-plan"))).toBe(true);
    expect(app.shows("id:plans-filtered-row-first")).toBe(false);
    expect(app.shows("id:plans-filtered-row-shared >> text:In repo")).toBe(true);
    expect(app.accessibility("id:plans-filtered-row-shared")?.selected).toBe(true);
  });

  test("shows zero and partial progress and gives the complete check its accessible name", async () => {
    const app = await open();
    expect(app.shows("id:plans-progress-start >> text:0/3")).toBe(true);
    expect(app.shows("id:plans-progress-partial >> text:2/3")).toBe(true);
    expect(app.accessibility("id:plans-progress-done")?.name).toBe("Done");
    expect(app.texts()).not.toContain("3/3");
  });

  test("opens the exact plan and toggles its pin without opening the row again", async () => {
    const app = await open();
    const row = "id:plans-main-row-first";
    const openCall = `open:${fixtureProject.path}:first:${fixturePlans[0].title}`;
    expect(app.accessibility(`${row}-open`)?.role).toBe("button");
    await app.press(`${row}-open`);
    expect(probeCount(app, openCall)).toBe(1);
    await app.hover(row);
    expect(app.accessibility(`${row}-pin`)?.pressed).toBe("true");
    await app.press(`${row}-pin`);
    expect(probeCount(app, "pin:first:false")).toBe(1);
    expect(probeCount(app, openCall)).toBe(1);
    expect(app.accessibility(`${row}-pin`)?.pressed).toBe("false");
  });

  test("keyboard: focus inside a plan row shows its actions and fades its date, as hover does", async () => {
    const app = await open();
    const row = "id:plans-main-row-first";
    expect(app.viewStyle(`${row}-pin`)?.effectiveOpacity).toBe(0);
    for (let step = 0; step < 40 && app.viewStyle(`${row}-pin`)?.effectiveOpacity !== 1; step++) await app.keyboard.press("tab");
    expect(app.viewStyle(`${row}-pin`)?.effectiveOpacity).toBe(1);
    expect(app.viewStyle(`${row}-meta`)?.effectiveOpacity).toBe(0);
  });

  test("touch: holding a row opens its plan menu and leaves the date, as the actions stay hidden without a pointer", async () => {
    const app = await openUnit("plans-section", { platform: "ios" });
    const row = "id:plans-main-row-first";
    expect(app.viewStyle(`${row}-meta`)?.effectiveOpacity).toBe(1);
    expect(app.viewStyle(`${row}-more`)?.effectiveOpacity).toBe(0);
    await app.longPress(row);
    await app.waitFor("role:menuitem[Delete plan]");
    expect(app.viewStyle(`${row}-more`)?.effectiveOpacity).toBe(0);
    expect(app.viewStyle(`${row}-meta`)?.effectiveOpacity).toBe(1);
    expect(app.viewStyle("id:plans-main-row-shared-meta")?.effectiveOpacity).toBe(1);
  });

  test("Enter creates a titled plan and opens it with the same project", async () => {
    const app = await open();
    const field = "id:plans-main-composer-field";
    await app.type(field, "  Prepare the release  ");
    await app.keyboard.press("enter");
    expect(probeCount(app, `create:${fixtureProject.path}:Prepare the release:""`)).toBe(1);
    expect(probeCount(app, `open:${fixtureProject.path}:created:Prepare the release`)).toBe(1);
  });

  test("a refused create restores the draft", async () => {
    const app = await open();
    const field = "id:plans-main-composer-field";
    await app.type(field, "Refused plan");
    await app.keyboard.press("enter");
    expect(app.value(field)).toBe("Refused plan");
    expect(probeCount(app, `open:${fixtureProject.path}:created:Refused plan`)).toBe(0);
  });

  test("imports the parsed title and body once without opening the plan", async () => {
    const app = await open();
    const button = "id:plans-main-import";
    expect(app.accessibility(button)?.name).toBe("Import plan from file");
    await app.press(button);
    expect(probeCount(app, `pick:${fixtureProject.path}`)).toBe(1);
    expect(probeCount(app, `create:${fixtureProject.path}:Fixture import:${JSON.stringify("## Steps\n\n- [ ] Verify")}`)).toBe(1);
    expect(probeCount(app, `open:${fixtureProject.path}:created:Fixture import`)).toBe(0);
    expect(app.texts()).toContain("Plan imported");
  });

  test("an empty or unreadable file gets its own message; a pending read disables import", async () => {
    const app = await open();
    await app.press("id:plans-empty-import");
    expect(app.texts()).toContain("Plan file is empty");
    await app.press("id:plans-no-results-import");
    expect(app.texts()).toContain("Fixture read error");
    const pending = "id:plans-narrow-import";
    await app.press(pending);
    expect(app.enabled(pending)).toBe(false);
    await expect(app.press(pending)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `pick:${fixtureProject.path}/plans-narrow`)).toBe(1);
  });

  test("the menu hides a pending delete while leaving other rows in place", async () => {
    const app = await open();
    const row = "id:plans-main-row-first";
    await app.rightClick(row);
    await app.press("role:menuitem[Delete plan]");
    expect(probeCount(app, "delete:first")).toBe(1);
    expect(app.shows(row)).toBe(false);
    expect(app.shows("id:plans-main-row-shared")).toBe(true);
  });
});
