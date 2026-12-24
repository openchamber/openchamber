import { expect, open, test } from "nsh/test";

import { machine } from "../../src/ui/machines-section.states";

const dialog = (part: string) => `id:machines-account-dialog-${part}`;

test("Add to your account starts the machine's job, keeps the focus while it is polled, and Cancel stops it", async () => {
  const app = await open("./machine-account-job-app.tsx", { platform: "linux", width: 1280, height: 900 });
  await app.press("text:Add to your account");
  await app.waitFor(dialog("start"));
  await app.press(dialog("start"));
  await app.waitFor(dialog("match"));
  const calls = () => app.texts()[1];
  expect(calls()).toBe(`start:${machine.id}:false`);

  await app.keyboard.press("tab");
  await app.keyboard.press("enter");
  expect(calls()).toBe(`start:${machine.id}:false match`);
  const before = Number(app.texts()[0]);
  for (const step of [1, 2, 3]) await app.setViewport(1280, 900 + step);
  expect(Number(app.texts()[0])).toBe(before + 3);
  await app.keyboard.press("enter");
  expect(calls()).toBe(`start:${machine.id}:false match match`);

  await app.press(dialog("cancel"));
  await app.waitUntil(() => app.count(dialog("title")) === 0);
  expect(calls()).toBe(`start:${machine.id}:false match match cancel:${machine.id} reload`);
});
