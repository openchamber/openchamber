import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/settings-legacy-format-note/react.dark.layout.json";
import reactLight from "../../units/settings-legacy-format-note/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`settings legacy format note fixture, ${scheme}`, async () => {
    const app = await openUnit(
      "settings-legacy-format-note",
      { platform: "linux", colorScheme: scheme },
      { reportPlatform: "true" },
    );
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;

    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(
      Math.ceil(Math.max(fixture.width, react.root.width)),
      Math.ceil(Math.max(fixture.height, react.root.height)),
    );
    if (os === "linux") {
      const wide = react.nodes.find((node) => node.testID === "legacy-note-with-path");
      const wrapped = app.layout("id:legacy-note-narrow");
      if (!wide || !wrapped) throw new Error("Missing legacy note layout");
      expect(app.layout("id:legacy-note-with-path")?.height).toBe(wide.bounds.height);
      expect(wrapped.height).toBeGreaterThan(wide.bounds.height);
      expect(app.layout("id:legacy-note-narrow-rtl")?.height).toBe(wrapped.height);
    }
    await app.screenshot(`units/settings-legacy-format-note/${os}.${scheme}.png`);
  });
}
