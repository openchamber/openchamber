import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/git-settings/react.dark.layout.json";
import reactLight from "../../units/git-settings/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`git-settings fixture, ${scheme}`, async () => {
    const app = await openUnit("git-settings", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor("id:git-settings-rtl-gitignored-control");
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    const os = app.storage()[PROBE_KEY]?.match(/(?:^|\n)platform:(\w+)/)?.[1];
    if (!os) throw new Error("Missing Git Settings fixture platform");
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/git-settings/${os}.${scheme}.png`);
  });
}
