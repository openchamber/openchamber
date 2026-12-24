import { expectReactBox, matchesReactHeight } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { activityStates, contextStates } from "../../src/ui/subagent-live.states";
import reactDark from "../../units/subagent-live/react.dark.layout.json";
import reactLight from "../../units/subagent-live/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...activityStates, ...contextStates];

describe("SubagentLive", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("subagent-live", { colorScheme: scheme });
      await app.waitFor("id:subagent-live-thinking");
      for (const { id } of states) {
        for (const testID of [id, `${id}-frame`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          const hidden = testID === id && (id === "subagent-live-context-empty" || id === "subagent-live-context-compacted");
          expect({ testID, reference: !!expected }).toEqual({ testID, reference: !hidden });
          if (!expected) {
            expect({ testID, shown: app.count(`id:${testID}`) }).toEqual({ testID, shown: 0 });
            continue;
          }
          expectReactBox({
            testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
          }, { testID, height: expected.bounds.height, fill: expected.background });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("subagent-live");
    await app.waitFor("id:subagent-live-thinking");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("shows recent progress, keeps the last call, and respects quiet and alerts-only rows", async () => {
    const app = await openUnit("subagent-live");
    await app.waitFor("id:subagent-live-thinking");
    const shows = (row: string, text: string) => app.shows(`id:subagent-live-${row} >> text:${text}`);
    expect(shows("empty", "explore · OpenCode")).toBe(true);
    expect(shows("quiet", "explore / high")).toBe(true);
    expect(shows("alerts-only", "explore / low")).toBe(true);
    expect(matchesReactHeight(app.layout("id:subagent-live-quiet-null")?.height, 0)).toBe(true);
    expect(matchesReactHeight(app.layout("id:subagent-live-no-identity")?.height, 0)).toBe(true);
    expect(shows("thinking", "Réfléchit · explore · OpenCode")).toBe(true);
    expect(shows("writing", "Rédige")).toBe(true);
    expect(shows("tool", "git status --short · explore · OpenCode")).toBe(true);
    expect(shows("tool-elapsed", "git status --short · 12s · explore · OpenCode")).toBe(true);
    expect(shows("pending-tool", "Read File main.ts · explore · OpenCode")).toBe(true);
    expect(shows("last-tool", "Read File main.ts · explore · OpenCode")).toBe(true);
    expect(shows("silent", "Silencieux depuis 1m 32s · explore · OpenCode")).toBe(true);
    expect(shows("retry", "Nouvelle tentative")).toBe(true);
    expect(shows("retry-time", "Nouvelle tentative dans 8s")).toBe(true);
    expect(shows("retry-attempt", "Service indisponible · Nouvelle tentative (essai 3) · explore · OpenCode")).toBe(true);
  });

  test("updates elapsed time, silence, and an expiring retry without a new session snapshot", async () => {
    const app = await openUnit("subagent-live", { clock: { time: new Date("2026-01-01T12:00:00Z").getTime() } }, { live: "true" });
    await app.waitFor("id:subagent-live-thinking");
    const shows = (row: string, text: string) => app.shows(`id:subagent-live-${row} >> text:${text}`);
    expect(shows("tool-elapsed", "git status --short · explore · OpenCode")).toBe(true);
    expect(shows("quiet", "explore / high")).toBe(true);
    expect(shows("retry-time", "Nouvelle tentative dans 2s")).toBe(true);
    expect(shows("retry-relative", "Nouvelle tentative dans 2s")).toBe(true);
    await app.wait(1_000);
    expect(shows("tool-elapsed", "git status --short · 10s · explore · OpenCode")).toBe(true);
    expect(shows("quiet", "Silencieux depuis 1m 30s · explore · OpenCode")).toBe(true);
    expect(shows("retry-time", "Nouvelle tentative dans 1s")).toBe(true);
    expect(shows("retry-relative", "Nouvelle tentative dans 1s")).toBe(true);
    await app.wait(1_000);
    expect(shows("retry-time", "Nouvelle tentative")).toBe(true);
    expect(shows("retry-relative", "Nouvelle tentative")).toBe(true);
  });

  test("reports rounded context from the answering, selected or fallback limit and hides missing or compacted readings", async () => {
    const app = await openUnit("subagent-live");
    await app.waitFor("id:subagent-live-thinking");
    for (const [id, percent] of [["answering", 41], ["selected", 50], ["critical", 80], ["over-limit", 115]] as const) {
      const selector = `id:subagent-live-context-${id}`;
      expect(app.shows(`label:Contexte rempli à ${percent} %`)).toBe(true);
      expect(app.accessibility(selector)?.name).toBe(`Contexte rempli à ${percent} %`);
    }
    expect(app.count("id:subagent-live-context-empty")).toBe(0);
    expect(app.count("id:subagent-live-context-compacted")).toBe(0);
  });
});
