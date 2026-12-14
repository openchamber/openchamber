import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { WORKFLOW_ANSWER_BASE } from "../../src/ui/workflow-answer-block.states";
import reactDark from "../../units/workflow-answer-block/react.dark.layout.json";
import reactLight from "../../units/workflow-answer-block/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`workflow-answer-block fixture, ${scheme}`, async () => {
    const app = await openUnit("workflow-answer-block", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    await app.waitFor(`id:${WORKFLOW_ANSWER_BASE}-toggle`);
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(`units/workflow-answer-block/${os}.${scheme}.png`);
  });
}
