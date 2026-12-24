import { expectReactBox } from "../helpers/react-box";
import { expectReactText } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { uiPageFrameStates } from "../../src/ui/ui-page-frame.states";
import reactDark from "../../units/ui-page-frame/react.dark.layout.json";
import reactLight from "../../units/ui-page-frame/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...uiPageFrameStates];
const DECLINABLE = ["ui-page-frame-waiting", "ui-page-frame-waiting-later", "ui-page-frame-narrow"];
const BLOCKING = ["ui-page-frame-waiting", "ui-page-frame-not-drawable", "ui-page-frame-narrow"];

describe("UiPageFrame", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("ui-page-frame", { colorScheme: scheme });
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
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("ui-page-frame");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("only a page the turn waits on is brought into view, once", async () => {
    const app = await openUnit("ui-page-frame");
    for (const { id } of states) {
      expect({ id, revealed: probeCount(app, `waiting:part-${id}`) }).toEqual({ id, revealed: BLOCKING.includes(id) ? 1 : 0 });
    }
  });

  test("the decline button is offered only while a page that could be drawn waits for an answer", async () => {
    const app = await openUnit("ui-page-frame");
    for (const { id } of states) {
      expect({ id, decline: app.shows(`id:${id}-decline`) }).toEqual({ id, decline: DECLINABLE.includes(id) });
    }
    const button = app.accessibility("id:ui-page-frame-waiting-decline");
    expect(button?.role).toBe("button");
    expect(button?.name).toBe("Decline");
    expect(button?.disabled).toBe(false);
  });

  test("declining sends one declined answer and the page then says it was declined", async () => {
    const app = await openUnit("ui-page-frame");
    await app.press("id:ui-page-frame-waiting-decline");
    expect(probeCount(app, "answer:call-ui-page-frame-waiting:declined")).toBe(1);
    await app.waitFor("id:ui-page-frame-waiting-decline", { state: "gone" });
    expect(probeCount(app, "answer:call-ui-page-frame-waiting:summary")).toBe(0);
    await app.waitUntil(() => app.texts().filter((text) => text === "Declined").length === 3);
  });

  test("while the decline is on its way the button is disabled and a second press sends nothing", async () => {
    const app = await openUnit("ui-page-frame");
    await app.press("id:ui-page-frame-narrow-decline");
    expect(probeCount(app, "answer:call-ui-page-frame-narrow:declined")).toBe(1);
    expect(app.enabled("id:ui-page-frame-narrow-decline")).toBe(false);
    expect(app.accessibility("id:ui-page-frame-narrow-decline")?.disabled).toBe(true);
    await expect(app.press("id:ui-page-frame-narrow-decline")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "answer:call-ui-page-frame-narrow:declined")).toBe(1);
    expect(app.texts()).toContain("Waiting for your answer on the page");
  });

  test("a page that cannot be drawn is reported once when the turn waits on it, a later one not before the catalog is in", async () => {
    const app = await openUnit("ui-page-frame");
    await app.waitUntil(() => probeCount(app, "answer:call-ui-page-frame-not-drawable:not-drawn") === 1);
    expect(probeCount(app, "answer:call-ui-page-frame-not-drawable-later:not-drawn")).toBe(0);
    for (const { id } of states) {
      if (id === "ui-page-frame-not-drawable") continue;
      expect({ id, reported: probeCount(app, `answer:call-${id}:not-drawn`) }).toEqual({ id, reported: 0 });
    }
  });

  test("each answer state says what happened under the page", async () => {
    const app = await openUnit("ui-page-frame");
    const texts = app.texts();
    expect(texts).toContain("Answered: Red");
    expect(texts).toContain("Answered: Red · with a darker border");
    expect(texts).toContain("Answered in the chat");
    expect(texts).toContain("You wrote in the chat before this page");
    expect(texts).toContain("Sent back to the agent to fix");
    expect(texts).toContain("Not answered");
    expect(texts.filter((text) => text === "Declined")).toHaveLength(2);
    expect(app.shows("id:ui-page-frame-show-status")).toBe(false);
    expect(app.shows("id:ui-page-frame-later-status")).toBe(false);
  });

  test("an answer the agent has not got yet is marked beside the summary, as its own text", async () => {
    const app = await openUnit("ui-page-frame");
    const texts = app.texts();
    expect(texts.filter((text) => text === "· not delivered to the agent yet")).toHaveLength(3);
    expect(texts).not.toContain("Answered: Red· not delivered to the agent yet");
  });
});
