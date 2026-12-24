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

test("the btw panel insets rows and cards as React's columns do and shows no model row under a reply", async () => {
  const app = await open("./btw-long-form-app.tsx", {
    platform: "macos", width: 700, height: 800, host: { params: { fixtures: "tests/fixtures/transcript-small" } },
  });
  await app.waitFor("id:btw-body");
  const reach = async (id: string) => {
    for (let step = 0; step < 40 && !app.layout(id); step += 1) await app.scroll("id:btw-transcript", -300);
    const box = app.layout(id);
    if (!box) throw new Error(`Never reached ${id}`);
    return box;
  };
  const panel = await reach("id:btw-body");
  expect(app.viewStyle("id:btw-transcript")?.backgroundColor ?? null).toBe(null);
  const card = await reach("id:btw-form-frm_long");
  expect([card.x - panel.x, panel.width - card.width]).toEqual([28, 62]);
  await reach("id:transcript-row-t:msg_25d1e0528001rs94CF2CqLhan0:text:0");
  expect(app.layout("id:transcript-row-f:msg_25d1e0528001rs94CF2CqLhan0")?.height ?? 0).toBe(0);
  const prompt = await reach("id:transcript-row-u:msg_25d1dff2a00185IIPL5wglGYdG");
  expect([prompt.x - panel.x, panel.width - prompt.width]).toEqual([28, 62]);
});
