import { expectReactText } from "../helpers/react-text";
import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { first, RECEIVED_UNIT } from "../../src/ui/received-pages-tab.states";
import reactDark from "../../units/received-pages-tab/react.dark.layout.json";
import reactLight from "../../units/received-pages-tab/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const viewport = `id:${RECEIVED_UNIT}`;
const id = (part: string) => `id:${RECEIVED_UNIT}-list-${part}`;
const open = (state?: string) => openUnit(state ? `${RECEIVED_UNIT}-${state}` : RECEIVED_UNIT);

describe("ReceivedPagesTab", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the scroll viewport and received rows match React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(RECEIVED_UNIT, { colorScheme: scheme });
      await app.waitUntil(() => app.texts().includes("Release choices"));
      for (const testID of [RECEIVED_UNIT, `${RECEIVED_UNIT}-list-release`, `${RECEIVED_UNIT}-list-rollout`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
        expect(expected).toBeDefined();
        expectReactBox({ id: expected?.testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected?.bounds.height, fill: expected?.background });
      }
      const texts = react.nodes.filter((node: { text: string | null }) => node.text);
      expect(texts.length).toBeGreaterThan(0);
      for (const node of texts) expectReactText(app.texts(), node.text);
    });
  }

  test("rows reach both paddings, with no room kept for a scrollbar", async () => {
    const app = await open();
    expect(app.layout(viewport)?.width).toBe(400);
    expect(app.layout(id("release"))?.width).toBe(400 - 2 * 8);
  });

  test("open passes the received ID and the title users see, including the translated fallback", async () => {
    const app = await open();
    expect(app.accessibility(id("release"))?.role).toBe("button");
    await app.press(id("release"));
    expect(probeCount(app, `received:${first.receivedId}:${first.title}`)).toBe(1);
    await app.press(id("rollout"));
    expect(probeCount(app, "received:rollout:Shared page")).toBe(1);
  });

  test("an outgoing page opens its own session, and a received page opens separately", async () => {
    const app = await open("waiting");
    const chat = id("waiting-page-call_feedback-open");
    expect(app.accessibility(chat)).toMatchObject({ role: "button", name: "Open chat" });
    await app.press(chat);
    expect(probeCount(app, "session:ses_pending_feedback")).toBe(1);
    await app.press(id("received-release"));
    expect(probeCount(app, "received:release:Release choices")).toBe(1);
  });

  test("empty and failed feeds are distinct; retry puts the returned page in the same tab", async () => {
    const empty = await open("empty");
    expect(empty.texts()).toContain("No one has shared a page with you yet.");
    const failed = await open("error");
    expect(failed.texts()).toContain("Couldn't load the shared pages.");
    await failed.press(id("retry"));
    expect(failed.texts()).toContain("Release choices");
    expect(failed.texts()).not.toContain("Couldn't load the shared pages.");
  });

  test("the same tab restores its scroll when re-opened", async () => {
    const app = await open("revisit");
    const row = id("page-2");
    const original = app.layout(row)?.y ?? 0;
    await app.scroll(viewport, 140);
    const away = app.layout(row)?.y ?? original;
    expect(away).toBeLessThan(original);
    await app.press("id:received-toggle");
    expect(app.count(viewport)).toBe(0);
    await app.press("id:received-toggle");
    await app.waitUntil(() => app.layout(row)?.y === away);
    expect(app.layout(row)?.y).toBe(away);
  });
});
