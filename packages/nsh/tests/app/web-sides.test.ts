import { expect, test } from "nsh/test";
import { listSharedSides } from "../../scripts/web-sides.mjs";

const none: string[] = [];
const sides = () => ({
  nsh_part_menu: { url: "nsh-menu.1a.wasm", needs: ["used"], gate: "nsh_part_menu" },
  nsh_part_overlays: { url: "nsh-overlays.2b.wasm", needs: ["used"], gate: "nsh_part_overlays" },
  nsh_part_plot: { url: "nsh-plot.3c.wasm", needs: none, gate: "nsh_part_plot" },
  used: { url: "nsh-menu~overlays~1-more.4d.wasm", needs: none },
});

test("a shared file that no part of the engine lists loads with the parts it was made for", () => {
  const page = { ...sides(), unlisted: { url: "nsh-menu~overlays.5e.wasm", needs: ["used"] } };
  expect(listSharedSides(page)).toEqual(["nsh-menu~overlays.5e.wasm"]);
  expect(page.nsh_part_menu.needs).toEqual(["used", "unlisted"]);
  expect(page.nsh_part_overlays.needs).toEqual(["used", "unlisted"]);
  expect(page.nsh_part_plot.needs).toEqual([]);
});

test("every part waits for one whose name was cut short, and a complete page stays as it is", () => {
  const cut = { ...sides(), unlisted: { url: "nsh-menu~overlays~2-more.5e.wasm", needs: none } };
  listSharedSides(cut);
  expect(cut.nsh_part_plot.needs).toEqual(["unlisted"]);
  const complete = sides();
  expect(listSharedSides(complete)).toEqual([]);
  expect(complete).toEqual(sides());
});

test("a part that alone misses its shared file gets it, also when a part of the name is cut off", () => {
  const page = sides();
  page.nsh_part_overlays.needs = none;
  expect(listSharedSides(page)).toEqual(["nsh-menu~overlays~1-more.4d.wasm"]);
  expect(page.nsh_part_menu.needs).toEqual(["used"]);
  expect(page.nsh_part_overlays.needs).toEqual(["used"]);
  expect(page.nsh_part_plot.needs).toEqual([]);
});

test("a shared file reached through another one is not listed twice", () => {
  const page = { ...sides(), below: { url: "nsh-menu~overlays.6f.wasm", needs: none } };
  page.used.needs = ["below"];
  expect(listSharedSides(page)).toEqual([]);
});
