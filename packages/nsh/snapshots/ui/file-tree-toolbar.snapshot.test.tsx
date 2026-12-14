import { expect, open, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { fileTreeToolbarStates } from "../../src/ui/file-tree-toolbar.states";
import reactDark from "../../units/file-tree-toolbar/react.dark.layout.json";
import reactLight from "../../units/file-tree-toolbar/react.light.layout.json";
import { headless } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`file-tree-toolbar fixture, ${scheme}`, async () => {
    const app = await open("../../harness/Harness.tsx", {
      width: 1280,
      height: 800,
      colorScheme: scheme,
      host: { params: { unit: "file-tree-toolbar", reportPlatform: "true" } },
    });
    await app.waitFor(`id:${fileTreeToolbarStates[0].id}`);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/file-tree-toolbar/${os}.${scheme}.png`);
  });
}
