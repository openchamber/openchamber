import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/session-sidebar/react.dark.layout.json";
import reactLight from "../../units/session-sidebar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const unit = "session-sidebar";
const open = (branch: string) => openUnit(unit, {}, { state: `${unit}-${branch}` });

describe("SessionSidebar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`desktop sidebar matches React in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of [`${unit}-desktop`, `${unit}-desktop-add-project`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        const selector = `id:${id}`;
        await app.waitFor(selector);
        expectReactBox({ id: expected?.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: expected?.testID, height: expected.bounds.height, fill: expected.background });
      }
      expectReactTexts(app, react.nodes);
    });
  }

  test("a hidden sidebar holds its chrome, without mounting the list until visible", async () => {
    const app = await open("hidden");
    expect(app.count(`id:${unit}-hidden`)).toBe(1);
    expect(app.count(`id:${unit}-hidden-collection`)).toBe(0);
    expect(app.count(`id:${unit}-hidden-add-project`)).toBe(0);
  });

  test("the empty project action opens the project picker once", async () => {
    const app = await open("desktop");
    const id = `${unit}-desktop`;
    const add = `id:${id}-add-project`;
    expect(app.texts()).toContain("No projects yet");
    expect(app.accessibility(add)).toMatchObject({ name: "Add project", role: "button", disabled: false });
    await app.press(add);
    await app.waitUntil(() => probeCount(app, `${id}:add-project`) === 1);
  });

  test("mobile settings closes the session switcher before opening Settings", async () => {
    const app = await open("mobile");
    const id = `${unit}-mobile`;
    const settings = "label:Settings";
    expect(app.accessibility(settings)).toMatchObject({ name: "Settings", role: "button", disabled: false });
    await app.press(settings);
    await app.waitUntil(() => probeCount(app, `${id}:settings`) === 1);
    expect((app.storage()[PROBE_KEY] ?? "").split("\n")).toEqual([`${id}:switcher:false`, `${id}:settings`]);
  });

  test("phone renders the caller's list and search result without desktop chrome", async () => {
    const app = await open("phone-search");
    const id = `${unit}-phone-search`;
    await app.waitFor(`id:${id}-empty-search`);
    expect(app.texts()).toContain("No matching sessions");
    expect(app.count(`id:${id}-header`)).toBe(0);
    expect(app.count("label:Settings")).toBe(0);
  });

  test("the footer opens the existing update dialog for a pending update", async () => {
    const app = await open("update");
    const update = "label:Update";
    expect(app.accessibility(update)).toMatchObject({ role: "button", disabled: false });
    await app.press(update);
    await app.waitFor("id:update-dialog");
    expect(app.texts().join("\n")).toContain("2.0.0");
  });
});
