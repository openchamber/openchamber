import { expect, open, test } from "nsh/test";

const SUBMIT = "id:btw-form-frm_long-submit";

test("a form taller than the btw panel scrolls with the fork's rows, so its Submit is reachable", async () => {
  const app = await open("./btw-long-form-app.tsx", {
    platform: "macos", width: 1280, height: 800, host: { params: { fixtures: "tests/fixtures/transcript-small" } },
  });
  await app.waitFor("id:btw-body");
  const body = app.layout("id:btw-body");
  expect(body?.height ?? 0).toBeLessThanOrEqual(440);

  const inside = () => {
    const submit = app.layout(SUBMIT);
    const box = app.layout("id:btw-body");
    return Boolean(submit && box && submit.height > 0 && submit.y >= box.y && submit.y + submit.height <= box.y + box.height);
  };
  for (let step = 0; step < 40 && !inside(); step += 1) await app.scroll("id:btw-transcript", 240);
  expect(inside()).toBe(true);
  expect(app.count("id:btw-footer")).toBe(1);
});
