import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { queuedMessagesStripStates } from "../../src/ui/queued-messages-strip.states";
import reactDark from "../../units/queued-messages-strip/react.dark.layout.json";
import reactLight from "../../units/queued-messages-strip/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const UNIT = "queued-messages-strip";
const states = [...queuedMessagesStripStates];

describe("QueuedMessagesStrip", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("renders nothing while the queue is empty or there is no target", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:queued-strip-empty")).toBe(0);
    expect(app.count("id:queued-strip-no-target")).toBe(0);
  });

  test("one message is its own row with its actions and no header", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("Also pull main");
    expect(app.accessibility("id:queued-strip-single")?.role).toBe("group");
    expect(app.accessibility("id:queued-strip-single")?.label).toBe("Queued messages");
    expect(app.count("id:queued-strip-single-header")).toBe(0);
    expect(app.count("id:queued-strip-single-row-q1-handle")).toBe(0);
    await app.press("id:queued-strip-single-row-q1-send");
    await app.press("id:queued-strip-single-row-q1-edit");
    expect(probeCount(app, "queued-strip-single:send:q1")).toBe(1);
    expect(probeCount(app, "queued-strip-single:edit:q1")).toBe(1);
    expect(app.accessibility("id:queued-strip-single-row-q1-remove")?.name).toBe("Remove from queue");
    await app.press("id:queued-strip-single-row-q1-remove");
    expect(probeCount(app, "queued-strip-single:remove:q1")).toBe(1);
  });

  test("several messages collapse into a count that expands into a reorderable list", async () => {
    const app = await openUnit(UNIT);
    const header = "id:queued-strip-several-header";
    expect(app.texts()).toContain("Queued messages 3");
    expect(app.texts()).not.toContain("Second");
    expect(app.accessibility(header)?.expanded).toBe(false);
    await app.press(header);
    await app.waitFor("id:queued-strip-several-row-q2");
    expect(app.accessibility(header)?.expanded).toBe(true);
    expect(app.texts()).toContain("Second");
    for (const id of ["q1", "q2", "q3"]) {
      expect(app.accessibility(`id:queued-strip-several-row-${id}-handle`)?.name).toBe("Drag to reorder");
    }
    await app.press(header);
    await app.waitFor("id:queued-strip-several-row-q2", { state: "gone" });
  });

  test("dragging a row by its handle onto the next one reorders the queue", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:queued-strip-several-header");
    await app.waitFor("id:queued-strip-several-row-q1-handle");
    await app.drag("id:queued-strip-several-row-q1-handle", { x: 0, y: 34 });
    await app.waitUntil(() => probeCount(app, "queued-strip-several:reorder:q1>q2") === 1);
  });

  test("a row names its captured agent only while the composer is on another one", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:queued-strip-single-agent-row-q1-agent")).toBe(1);
    expect(app.count("id:queued-strip-same-agent-row-q1-agent")).toBe(0);
    expect(app.texts()).toContain("Build");
  });

  test("a goal shows its mark, a scheduled task has no edit or send, an empty message says so", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:queued-strip-goal-row-q1-goal")?.label).toBe("Starts a goal when sent");
    expect(app.count("id:queued-strip-scheduled-row-q1-edit")).toBe(0);
    expect(app.count("id:queued-strip-scheduled-row-q1-send")).toBe(0);
    expect(app.count("id:queued-strip-scheduled-row-q1-remove")).toBe(1);
    expect(app.texts()).toContain("(empty)");
  });
  test("offline, Send says to reconnect and takes no press, Edit and Remove still work", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:queued-fixture-offline");
    const send = "id:queued-strip-single-row-q1-send";
    await app.waitUntil(() => app.accessibility(send)?.disabled === true);
    expect(app.accessibility(send)?.name).toBe(t("connection.unavailable.reconnectToSend"));
    await pressDisabled(app, send);
    expect(probeCount(app, "queued-strip-single:send:q1")).toBe(0);
    await app.press("id:queued-strip-single-row-q1-edit");
    expect(probeCount(app, "queued-strip-single:edit:q1")).toBe(1);
    await app.press("id:queued-fixture-offline");
    await app.waitUntil(() => app.accessibility(send)?.disabled === false);
    expect(app.accessibility(send)?.name).toBe(t("chat.queuedMessage.send"));
  });
});
