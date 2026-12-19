import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sessionSidebarRowsStates } from "../../src/ui/session-sidebar-rows.states";
import reactDark from "../../units/session-sidebar-rows/react.dark.layout.json";
import reactLight from "../../units/session-sidebar-rows/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { PROBE_KEY } from "../../harness/probe";

const BASE = "session-sidebar-rows-base";
const MANY = "session-sidebar-rows-many";

const firstVisible = (app: App, id: string) => {
  const calls = (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(`first-visible:${id}:`));
  const last = calls.at(-1);
  return last === undefined ? null : Number(last.slice(`first-visible:${id}:`.length));
};

describe("SessionSidebarRows", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-sidebar-rows", { colorScheme: scheme });
      const ids = sessionSidebarRowsStates.flatMap((state) => [state.id, ...state.rows.map((row) => `${state.id}-row-${row.key}`)]);
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-sidebar-rows");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("rows follow the model in order, each with the spacing after it", async () => {
    const app = await openUnit("session-sidebar-rows");
    const state = sessionSidebarRowsStates.find((candidate) => candidate.id === BASE);
    let previous = Number.NEGATIVE_INFINITY;
    for (const row of state?.rows ?? []) {
      const box = app.layout(`id:${BASE}-row-${row.key}`);
      expect(box).not.toBeNull();
      expect((box?.y ?? 0) > previous).toBe(true);
      previous = box?.y ?? previous;
    }
    const label = app.layout(`id:${BASE}-label-s1-child-2`)?.height ?? 0;
    expect(app.layout(`id:${BASE}-row-s1-child-2`)?.height).toBe(label + 6);
    expect(app.layout(`id:${BASE}-row-s2`)?.height).toBe((app.layout(`id:${BASE}-label-s2`)?.height ?? 0) + 12);
    expect(app.layout(`id:${BASE}-row-s1`)?.height).toBe(app.layout(`id:${BASE}-label-s1`)?.height);
  });

  test("a long list mounts only the rows near the viewport and reports the first visible row as it scrolls", async () => {
    const app = await openUnit("session-sidebar-rows");
    expect(app.count(`id:${MANY}-row-many-60`)).toBe(0);
    await app.waitUntil(() => firstVisible(app, MANY) === 0, { timeout: 1000 });
    await app.scroll(`id:${MANY}`, 400);
    await app.waitUntil(() => (firstVisible(app, MANY) ?? 0) > 0, { timeout: 1000 });
  });
});
