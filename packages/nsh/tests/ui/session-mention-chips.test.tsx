import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import type { Part } from "@/lib/opencode/model";

import { sessionMentionChipsOf, withSessionMentionChips } from "../../src/ui/session-mention-chips";
import { sessionMentionChipsStates } from "../../src/ui/session-mention-chips.states";
import reactDark from "../../units/session-mention-chips/react.dark.layout.json";
import reactLight from "../../units/session-mention-chips/react.light.layout.json";
import { headless, openUnit } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const ids = sessionMentionChipsStates.flatMap((state) => [
  state.id,
  `${state.id}-frame`,
  ...state.links.map((link) => `${state.id}-${link.start}`),
]);

const keyOf = (target: { sessionId: string; messageId: string | null }) => `${target.sessionId}:${target.messageId ?? ""}`;

describe("sessionMentionChips", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-mention-chips", { colorScheme: scheme });
      for (const state of sessionMentionChipsStates) {
        const id = `${state.id}-frame`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(expected?.bounds.width).toBe(state.width);
        // The host gives no box to a view without a height, as the empty message's.
        expect(app.layout(`id:${id}`)?.width).toBe(expected?.bounds.height === 0 ? undefined : state.width);
      }
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        const state = sessionMentionChipsStates.find((entry) => id === entry.id || id === `${entry.id}-frame`);
        const line = 22;
        const height = app.layout(`id:${id}`)?.height ?? 0;
        if (state?.text) {
          // The host gives every letter one width and an inline chip the width of one letter, so a text can take another number of lines than React's. Each side is whole lines and nothing else.
          const fill = app.viewStyle(`id:${id}`)?.backgroundColor ?? null;
          expectReactBox({ id, rest: height % line, lines: height >= line, fill }, {
            id, rest: expected.bounds.height % line, lines: expected.bounds.height >= line, fill: expected.background,
          });
          continue;
        }
        expectReactBox({ id, height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-mention-chips");
    expectReactTexts(app, reactLight.nodes);
  });

  test("a link with a chip becomes the chip, one without keeps its text", async () => {
    const app = await openUnit("session-mention-chips");
    expect(app.count("id:mention-session-4")).toBe(1);
    expect(app.count("id:mention-unknown-10")).toBe(0);
    expect(app.count("id:mention-no-chips-4")).toBe(0);
    expect(app.count("id:mention-vscode-4")).toBe(0);
    expect(app.texts().join("\n")).toContain("openchamber://session/ses_other99");
  });

  test("text around a chip is kept on both sides, and text without chips is returned whole", () => {
    const text = "See openchamber://session/ses_a for it.";
    const chips = new Map([["ses_a:", { label: "Plan", title: "Plan", icon: "chat-3" as const }]]);
    const links = {
      findSessionLinks: () => [{ start: 4, end: text.indexOf(" for it."), target: { sessionId: "ses_a", messageId: null } }],
      sessionLinkKey: keyOf,
    };
    const nodes = withSessionMentionChips(text, chips, "k", links);
    expect(nodes.length).toBe(3);
    expect(nodes[0]).toBe("See ");
    expect(nodes[2]).toBe(" for it.");
    expect(withSessionMentionChips(text, new Map(), "k", links)).toEqual([text]);
    expect(withSessionMentionChips(text, chips, "k")).toEqual([text]);
  });

  test("chips come from session context parts only, and none in VS Code", () => {
    const parts: Part[] = [];
    const textPart: Part = { id: "p", sessionID: "s", messageID: "m", type: "text", text: "" };
    const quotePart: Part = { ...textPart, id: "quote" };
    const ignoredPart: Part = { ...textPart, id: "ignored" };
    const read = (part: Part) => {
      if (part.id === "quote") return {
        kind: "session-message" as const, sessionId: "ses_a", messageId: "msg_1", sessionTitle: "Plan", excerpt: "Draft three",
      };
      if (part.id === "ignored") return null;
      return { kind: "session" as const, sessionId: "ses_a", title: "Tweet *writing*" };
    };
    const withPart = sessionMentionChipsOf([textPart, quotePart, ignoredPart], {
      readContextPart: read,
      sessionLinkKey: keyOf,
    });
    expect([...withPart]).toEqual([
      ["ses_a:", { label: "Tweet *writing*", title: "Tweet *writing*", icon: "chat-3" }],
      ["ses_a:msg_1", { label: "Draft three", title: "Plan: Draft three", icon: "double-quotes-l" }],
    ]);
    expect(sessionMentionChipsOf(parts, { readContextPart: read, sessionLinkKey: keyOf }).size).toBe(0);
    expect(sessionMentionChipsOf([textPart], {
      readContextPart: read, sessionLinkKey: keyOf, isVSCodeRuntime: true,
    }).size).toBe(0);
  });

  test("the enabled inline button exposes its label and opens the exact target", async () => {
    const app = await openUnit("session-mention-chips");
    const session = "id:mention-session-4";
    const message = "id:mention-message-11";
    expect(app.accessibility(session)?.role).toBe("button");
    expect(app.accessibility(session)?.label).toBe("Badge rework");
    expect(app.enabled(session)).toBe(true);
    expect(app.enabled(message)).toBe(true);
    await app.press(session);
    expect(app.texts()).toContain("ses_badge01:");
    await app.press(message);
    expect(app.texts()).toContain("ses_badge01:msg_42");
  });

  test("Tab reaches both inline buttons and Enter and Space activate the focused target", async () => {
    const app = await openUnit("session-mention-chips");
    if (headless(app)) return;
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(app.texts()).toContain("ses_badge01:");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.texts()).toContain("ses_badge01:msg_42");
  });
});
