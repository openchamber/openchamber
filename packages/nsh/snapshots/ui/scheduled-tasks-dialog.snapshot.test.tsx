import { expect, test } from "nsh/test";

import reactDark from "../../units/scheduled-tasks-dialog/react.dark.layout.json";
import reactLight from "../../units/scheduled-tasks-dialog/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`scheduled tasks, ${scheme}`, async () => {
    const app = await openUnit("scheduled-tasks-dialog", { platform: "linux", colorScheme: scheme });
    await app.waitFor("id:scheduled-tasks-dialog-base-task-digest-name");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/scheduled-tasks-dialog/linux.${scheme}.png`);
  });
}
