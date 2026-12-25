import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { rowStates } from "../../src/ui/working-change-row.states";
import reactDark from "../../units/working-change-row/react.dark.layout.json";
import reactLight from "../../units/working-change-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("working-change-row");
const coldHeader = "id:git-file-header-unstaged-src/cold.ts";
const coldStage = "id:working-far-stage";

describe("WorkingChangeRow", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches near, offscreen, staged and busy rows in ${scheme}`, async () => {
      const app = await openUnit("working-change-row", { colorScheme: scheme });
      for (const { id } of rowStates) {
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React working change fixture ${id}`);
        expectReactBox({ id: expected?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected.bounds.height, fill: expected.background });
      }
    });
  }

  test("the offscreen placeholder presents the path and expands once", async () => {
    const app = await open();
    expect(app.accessibility(coldHeader)?.role).toBe("button");
    expect(app.accessibility(coldHeader)?.name).toBe("src/cold.ts");
    expect(app.accessibility(coldHeader)?.expanded).toBe(false);
    expect(app.shows(coldStage)).toBe(false);
    await app.press(coldHeader);
    expect(probeCount(app, "expand:working:src/cold.ts:true")).toBe(1);
    expect(app.shows(coldStage)).toBe(true);
    expect(app.accessibility(coldHeader)?.expanded).toBe(true);
    await app.keyboard.press("space");
    expect(probeCount(app, "expand:working:src/cold.ts:false")).toBe(1);
    expect(app.accessibility(coldHeader)?.expanded).toBe(false);
  });

  test("Tab upgrades the placeholder and Enter expands the focused header", async () => {
    const app = await open();
    for (let index = 0; index < 3; index++) await app.keyboard.press("tab");
    expect(app.shows(coldStage)).toBe(true);
    expect(app.accessibility(coldHeader)?.expanded).toBe(false);
    await app.keyboard.press("enter");
    expect(probeCount(app, "expand:working:src/cold.ts:true")).toBe(1);
  });

  test("nearby status mounts an untouched row and leaving restores the placeholder", async () => {
    const app = await open();
    await app.press("id:working-nearby");
    expect(app.shows(coldStage)).toBe(true);
    await app.press("id:working-nearby");
    expect(app.shows(coldHeader)).toBe(true);
    expect(app.shows(coldStage)).toBe(false);
  });

  test("the row subscribes to its observer once and follows its reports without resubscribing", async () => {
    const app = await open();
    expect(probeCount(app, "observe:working-far")).toBe(1);
    for (let index = 0; index < 4; index += 1) await app.press("id:working-nearby");
    expect(app.shows(coldHeader)).toBe(true);
    expect(app.shows(coldStage)).toBe(false);
    expect(probeCount(app, "observe:working-far")).toBe(1);
    expect(probeCount(app, "unobserve:working-far")).toBe(0);
  });

  test("an expanded row reads its file's diff and draws its lines", async () => {
    const app = await openUnit("working-change-row", {}, { diff: "true" });
    await app.waitUntil(() => app.texts().includes("after"));
    expect(app.texts()).toContain("before");
  });

  test("a finger held on Stage shows its hint and stages nothing, and a tap stages", async () => {
    const app = await openUnit("working-change-row", { platform: "ios", clock: {} });
    const stage = "id:working-near-stage";
    const hint = "text:Stage file";
    const effect = "stage:working:src/working.ts";
    await app.dragAndHold(stage, { x: 0 }, { hold: 650 });
    expect(app.shows(hint)).toBe(true);
    await app.drop();
    await app.clock?.runFor(300);
    expect(app.shows(hint)).toBe(false);
    expect(probeCount(app, effect)).toBe(0);
    await app.press(stage);
    expect(probeCount(app, effect)).toBe(1);
  });

  test("file actions use the row group and path without toggling the diff", async () => {
    const app = await open();
    for (const [id, name, effect] of [
      ["working-near-stage", "Stage src/working.ts", "stage:working:src/working.ts"],
      ["working-staged-stage", "Unstage src/staged.ts", "stage:staged:src/staged.ts"],
      ["working-near-revert", "Revert changes in src/working.ts", "revert:working:src/working.ts"],
    ]) {
      if (id === "working-near-revert") await app.hover("id:git-file-header-unstaged-src/working.ts");
      expect(app.accessibility(`id:${id}`)?.role).toBe("button");
      expect(app.accessibility(`id:${id}`)?.name).toBe(name);
      await app.press(`id:${id}`);
      expect(probeCount(app, effect)).toBe(1);
    }
    expect(app.accessibility("id:git-file-header-unstaged-src/working.ts")?.expanded).toBe(false);
    expect(app.accessibility("id:git-file-header-staged-src/staged.ts")?.expanded).toBe(false);
    await app.hover("id:git-file-header-staged-src/staged.ts");
    expect(app.shows("id:working-staged-revert")).toBe(false);
    await app.hover("id:git-file-header-unstaged-src/busy.ts");
    const busy = "id:working-busy-revert";
    expect(app.accessibility(busy)?.disabled).toBe(true);
    await expect(app.press(busy)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "revert:working:src/busy.ts")).toBe(0);
  });
});
