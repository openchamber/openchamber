import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { composerDialogsGuest, composerDialogsTracker } from "../../src/ui/render-composer-dialogs.states";
import reactDark from "../../units/render-composer-dialogs/react.dark.layout.json";
import reactLight from "../../units/render-composer-dialogs/react.light.layout.json";
import { PROBE_KEY } from "../../harness/probe";
import { openUnit } from "../helpers/open-unit";

const unit = "render-composer-dialogs";
const sheet = `${unit}-attachment`;
const open = (branch: string) => openUnit(unit, { platform: "ios", width: 390, height: 840 }, { state: `${unit}-${branch}` });

describe("renderComposerDialogs", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the attach menu matches the React fixture in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of [sheet, `${sheet}-camera`, `${sheet}-files`, `${sheet}-repository`, `${sheet}-tracker-linear`, `${sheet}-guest-fixture`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        const selector = `id:${id}`;
        await app.waitFor(selector);
        expectReactBox({ id: expected?.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id: expected?.testID, height: expected.bounds.height, fill: expected.background,
        });
      }
      const dimming = react.nodes.find((node: { testID: string | null }) => node.testID === `${sheet}-attach`);
      if (!dimming) throw new Error("Missing React layout for the dimming layer");
      expectReactBox({ id: dimming.testID, height: app.layout("id:panel-overlay")?.height, fill: app.viewStyle("id:panel-overlay")?.backgroundColor ?? null }, {
        id: dimming.testID, height: dimming.bounds.height, fill: dimming.background,
      });
    });
  }

  test("on a touch screen every row of the attach menu is 44 points tall", async () => {
    const app = await open("attachment");
    for (const id of ["camera", "files", "repository", "tracker-linear", "guest-fixture"]) {
      const selector = `id:${sheet}-${id}`;
      await app.waitFor(selector);
      expect({ id, height: app.layout(selector)?.height }).toEqual({ id, height: 44 });
    }
  });

  for (const [id, name, restore, action] of [
    ["camera", "Take photo", "cancel", "camera"],
    ["files", "Attach files", "cancel", "files"],
    ["repository", null, "skip", "repository"],
    ["tracker-linear", composerDialogsTracker.label, "skip", "tracker:linear"],
    ["guest-fixture", composerDialogsGuest.name, "skip", "guest:fixture"],
  ] as const) {
    test(`${id} closes the sheet before handing the action to the composer`, async () => {
      const app = await open("attachment");
      const target = `id:${sheet}-${id}`;
      await app.waitFor(target);
      const accessibility = app.accessibility(target);
      expect(accessibility).toMatchObject({ role: "button", disabled: false });
      if (name) expect(accessibility?.name).toBe(name);
      else expect(accessibility?.name).toContain("GitHub");
      await app.press(target);
      await app.waitUntil(() => app.storage()[PROBE_KEY]?.includes(`${sheet}:${action}`) === true);
      expect((app.storage()[PROBE_KEY] ?? "").split("\n")).toEqual([
        `${sheet}:${restore}-restore`,
        `${sheet}:attach:false`,
        `${sheet}:${action}`,
      ]);
      expect(app.count(target)).toBe(0);
    });
  }

  test("desktop and closed mobile modes leave the attachment controls hidden", async () => {
    for (const branch of ["desktop", "attachment-closed"]) {
      const app = await open(branch);
      expect(app.count(`id:${unit}-${branch}`)).toBe(1);
      expect(app.count(`id:${unit}-${branch}-camera`)).toBe(0);
    }
  });
});
