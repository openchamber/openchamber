import { expect, open, test } from "nsh/test";

import { probeCount } from "../helpers/open-unit";

const BODY = "id:rerun-body";

test("a row's updates and hover change the body in place, as React keeps its element", async () => {
  const app = await open("./session-timeline-row-body-rerun-app.tsx", { platform: "macos", width: 1280, height: 800 });
  await app.waitFor("id:rerun-done-hint");
  expect(probeCount(app, "done-hint-mount")).toBe(1);

  // Title, branch, title style, status, pinned mark, time: each update redraws its own slot.
  for (let step = 1; step <= 6; step++) await app.press("id:rerun-advance");
  await app.waitFor("id:rerun-pinned");
  expect(app.texts()).toContain("Renamed session");
  expect(app.texts()).toContain("2m");
  expect(app.count("id:rerun-status")).toBe(1);
  await app.press("id:rerun-hover");
  await app.press("id:rerun-hover");
  expect(app.count(BODY)).toBe(1);
  expect(probeCount(app, "done-hint-mount")).toBe(1);

  // The detailed layout opens its second line for the branch and still shows every slot once.
  await app.press("id:rerun-detailed");
  await app.waitFor("id:rerun-body-second-line");
  expect(app.count(BODY)).toBe(1);
  expect(app.count("id:rerun-done-hint")).toBe(1);
  expect(app.texts()).toContain("feature/rows");
});
