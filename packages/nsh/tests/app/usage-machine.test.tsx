import { expect, open, test } from "nsh/test";

import { settingsTargetPickerNodes } from "../../src/ui/settings-target-picker.states";

const [online] = settingsTargetPickerNodes;

test("choosing a machine on the Usage page makes Refresh ask that machine for its usage", async () => {
  const app = await open("./usage-machine-app.tsx", { platform: "linux", width: 1280, height: 900 });
  const picker = (name: string) => `label:Showing usage on ${name}. Click to switch machine.`;
  const asked = () => app.texts()[0] ?? "";
  await app.waitFor(picker("This computer"));
  expect(asked()).not.toContain("/nodes/");

  await app.press(picker("This computer"));
  await app.waitFor(`text:${online.name}`);
  await app.press(`text:${online.name}`);
  await app.waitFor(picker(online.name));
  await app.press("label:Refresh usage");
  await app.waitUntil(() => asked().includes(`/nodes/${online.id}@settings`));
});
