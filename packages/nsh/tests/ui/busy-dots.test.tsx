import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { openUnit } from "../helpers/open-unit";

const TRANSPARENT = "#00000000";

function shown(app: App): string {
  return [0, 1, 2].map((dot) => (app.spanStyle(`id:dots-${dot}`).color === TRANSPARENT ? " " : ".")).join("");
}

describe("BusyDots", () => {
  test("the dots fill in one a second, empty from the first, and never all disappear", async () => {
    const app = await openUnit("busy-dots", { clock: {} });
    const seen = [shown(app)];
    for (let second = 0; second < 5; second += 1) {
      await app.wait(1000);
      seen.push(shown(app));
    }
    expect(seen).toEqual([".  ", ".. ", "...", " ..", "  .", ".  "]);
  });

  test("a hidden dot keeps its width, so the line does not move", async () => {
    const app = await openUnit("busy-dots", { clock: {} });
    const width = app.layout("id:line")?.width;
    await app.wait(2000);
    expect(app.layout("id:line")?.width).toBe(width);
  });

  test("a line that names itself keeps the dots out of what screen readers say", async () => {
    const app = await openUnit("busy-dots");
    expect(app.texts().join("")).toContain("Working\u00a0...");
    expect(app.accessibility("id:line")?.name).toBe("Working");
  });
});
