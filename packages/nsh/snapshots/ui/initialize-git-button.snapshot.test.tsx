import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/initialize-git-button/react.dark.layout.json";
import reactLight from "../../units/initialize-git-button/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`initialize-git-button fixture, ${scheme}`, async () => {
    const app = await openUnit("initialize-git-button", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    const label = react.nodes.find((node: { testID: string | null }) => node.testID === "initialize-git-button-base")?.text;
    if (label) await app.waitUntil(() => app.texts().includes(label));
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/initialize-git-button/${os}.${scheme}.png`);
  });
}
