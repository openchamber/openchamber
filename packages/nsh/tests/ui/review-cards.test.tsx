import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { cardTestID, reviewAvatarStates, reviewDraftCardStates, reviewThreadCardStates } from "../../src/ui/review-cards.states";
import reactDark from "../../units/review-cards/react.dark.layout.json";
import reactLight from "../../units/review-cards/react.light.layout.json";
import { expectReactTexts } from "../helpers/react-text";
import { heightAroundTexts } from "../helpers/wrapped-text";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const states = [...reviewAvatarStates, ...reviewDraftCardStates, ...reviewThreadCardStates];
/** A comment's body around its text: 4 px above and 8 px below lines of 23 px. */
const BODY_PADDING = 12;
const BODY_LINE = 23;
const card = (state: string, part?: string) => `id:${cardTestID(state)}${part ? `-${part}` : ""}`;

describe("review cards against React", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("review-cards", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        // The test host wraps a comment into other lines than React, so the cards are compared around it.
        const body = `${cardTestID(id)}-body`;
        const bodyOfReact = react.nodes.find((node: { testID: string | null }) => node.testID === body);
        expect({ body, shown: app.count(`id:${body}`) }).toEqual({ body, shown: bodyOfReact ? 1 : 0 });
        const around = (height: number | undefined, text: number | undefined) => bodyOfReact
          ? heightAroundTexts(height, [{ height: (text ?? 0) - BODY_PADDING, line: BODY_LINE }])
          : height;
        expectReactBox({ id, height: around(app.layout(`id:${id}`)?.height, app.layout(`id:${body}`)?.height), fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: around(expected.bounds.height, bodyOfReact?.bounds.height), fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("review-cards");
    expectReactTexts(app, reactLight.nodes);
  });
});

describe("ReviewAvatar", () => {
  test("shows the login's first letter in capitals, and a question mark without a person", async () => {
    const app = await openUnit("review-cards");
    const texts = app.texts();
    expect(texts).toContain("M");
    expect(texts).toContain("?");
    expect(texts).toContain("O");
  });
});

describe("a review thread the host marks as outdated", () => {
  test("keeps the thread on screen and marks it", async () => {
    const app = await openUnit("review-cards");
    expect(app.shows(card("review-cards-thread-replies"))).toBe(true);
    expect(app.shows(card("review-cards-thread-replies", "outdated"))).toBe(true);
    expect(app.texts()).toContain(t("review.card.outdated"));
  });

  test("a thread the host says nothing about carries no marker", async () => {
    const app = await openUnit("review-cards");
    expect(app.shows(card("review-cards-thread-base"))).toBe(true);
    expect(app.count(card("review-cards-thread-base", "outdated"))).toBe(0);
  });

  test("a resolved outdated thread carries the marker while collapsed", async () => {
    const app = await openUnit("review-cards");
    expect(app.shows(card("review-cards-thread-resolved-many", "outdated"))).toBe(true);
  });
});

describe("ReviewDraftCard", () => {
  test("names the author as you and marks the comment pending", async () => {
    const app = await openUnit("review-cards");
    expect(app.texts()).toContain(t("review.card.you"));
    expect(app.texts()).toContain(t("review.card.pending"));
  });

  test("edit and delete are buttons named by their action", async () => {
    const app = await openUnit("review-cards");
    expect(app.accessibility(card("review-cards-draft-base", "edit"))).toMatchObject({ role: "button", name: t("inlineComment.actions.editComment"), disabled: false });
    expect(app.accessibility(card("review-cards-draft-base", "delete"))).toMatchObject({ role: "button", name: t("inlineComment.actions.deleteComment"), disabled: false });
  });

  test("without write access there is nothing to edit or delete", async () => {
    const app = await openUnit("review-cards");
    expect(app.shows(card("review-cards-draft-read-only"))).toBe(true);
    expect(app.count(card("review-cards-draft-read-only", "edit"))).toBe(0);
    expect(app.count(card("review-cards-draft-read-only", "delete"))).toBe(0);
  });

  test("delete asks the review once", async () => {
    const app = await openUnit("review-cards");
    await app.press(card("review-cards-draft-base", "delete"));
    expect(probeCount(app, "review-cards-draft-base:delete")).toBe(1);
    expect(probeCount(app, "review-cards-draft-base:update")).toBe(0);
  });

  test("while a delete is in flight both actions are disabled and a second press does nothing", async () => {
    const app = await openUnit("review-cards");
    await app.press(card("review-cards-draft-hanging", "delete"));
    expect(probeCount(app, "review-cards-draft-hanging:delete")).toBe(1);
    expect(app.accessibility(card("review-cards-draft-hanging", "delete"))?.disabled).toBe(true);
    expect(app.accessibility(card("review-cards-draft-hanging", "edit"))?.disabled).toBe(true);
    await pressDisabled(app, card("review-cards-draft-hanging", "delete"));
    await pressDisabled(app, card("review-cards-draft-hanging", "edit"));
    expect(probeCount(app, "review-cards-draft-hanging:delete")).toBe(1);
    expect(app.count(card("review-cards-draft-hanging", "edit"))).toBe(1);
  });

  test("edit swaps the card for the comment editor", async () => {
    const app = await openUnit("review-cards");
    await app.press(card("review-cards-draft-base", "edit"));
    expect(app.count(card("review-cards-draft-base", "edit"))).toBe(0);
    expect(app.count(card("review-cards-draft-base", "pending"))).toBe(0);
    expect(probeCount(app, "review-cards-draft-base:update")).toBe(0);
  });

  test("a max width is floored and never below 200", async () => {
    const app = await openUnit("review-cards");
    expect(app.layout(card("review-cards-draft-max-width"))?.width).toBe(260);
    expect(app.layout(card("review-cards-draft-max-width-floor"))?.width).toBe(200);
    expect(app.layout(card("review-cards-draft-base"))?.width).toBe(360);
  });
});

describe("ReviewThreadCard", () => {
  test("shows how long ago each comment was written", async () => {
    const app = await openUnit("review-cards");
    expect(app.texts()).toContain(t("common.relative.hoursAgoShort", { count: 3 }));
    expect(app.texts()).toContain(t("common.relative.justNow"));
    expect(app.texts()).toContain("—");
  });

  test("a resolved thread starts collapsed with its first comment and the reply count", async () => {
    const app = await openUnit("review-cards");
    expect(app.accessibility(card("review-cards-thread-resolved"))).toMatchObject({ role: "button", expanded: false });
    expect(app.count(card("review-cards-thread-resolved", "actions"))).toBe(0);
    const texts = app.texts();
    expect(texts).toContain(t("review.card.resolved"));
    expect(texts).toContain(t("review.card.replies.one", { count: 1 }));
    expect(texts).toContain(t("review.card.replies.other", { count: 3 }));
    expect(texts).toContain("octocat: This needs a **test** for the `expired` token case.");
  });

  test("pressing a collapsed thread opens it, and its resolve action now unresolves", async () => {
    const app = await openUnit("review-cards");
    await app.press(card("review-cards-thread-resolved"));
    await app.waitFor(card("review-cards-thread-resolved", "actions"));
    expect(app.accessibility(card("review-cards-thread-resolved", "resolve"))?.name).toBe(t("references.picker.thread.unresolve"));
    await app.press(card("review-cards-thread-resolved", "resolve"));
    expect(probeCount(app, "review-cards-thread-resolved:unresolve")).toBe(1);
    expect(probeCount(app, "review-cards-thread-resolved:resolve")).toBe(0);
  });

  test("an open thread resolves once", async () => {
    const app = await openUnit("review-cards");
    expect(app.accessibility(card("review-cards-thread-base", "resolve"))).toMatchObject({ role: "button", name: t("references.picker.thread.resolve") });
    await app.press(card("review-cards-thread-base", "resolve"));
    expect(probeCount(app, "review-cards-thread-base:resolve")).toBe(1);
  });

  test("while a resolve is in flight the action is disabled and a second press does nothing", async () => {
    const app = await openUnit("review-cards");
    await app.press(card("review-cards-thread-hanging", "resolve"));
    expect(app.accessibility(card("review-cards-thread-hanging", "resolve"))?.disabled).toBe(true);
    await pressDisabled(app, card("review-cards-thread-hanging", "resolve"));
    expect(probeCount(app, "review-cards-thread-hanging:resolve")).toBe(1);
  });

  test("attach hands the thread over once", async () => {
    const app = await openUnit("review-cards");
    expect(app.accessibility(card("review-cards-thread-base", "attach"))).toMatchObject({ role: "button", name: t("review.action.attach") });
    await app.press(card("review-cards-thread-base", "attach"));
    expect(probeCount(app, "review-cards-thread-base:attach")).toBe(1);
  });

  test("a thread that takes no replies or resolution keeps only attach", async () => {
    const app = await openUnit("review-cards");
    for (const state of ["review-cards-thread-read-only", "review-cards-thread-no-api"]) {
      expect(app.count(card(state, "reply-open"))).toBe(0);
      expect(app.count(card(state, "resolve"))).toBe(0);
      expect(app.shows(card(state, "attach"))).toBe(true);
    }
  });

  test("replies show below the first comment, one row each", async () => {
    const app = await openUnit("review-cards");
    expect(app.shows(card("review-cards-thread-replies", "reply-R1"))).toBe(true);
    expect(app.shows(card("review-cards-thread-replies", "reply-R2"))).toBe(true);
  });

  test("the reply field opens from its placeholder and sends once", async () => {
    const app = await openUnit("review-cards");
    expect(app.accessibility(card("review-cards-thread-base", "reply-open"))).toMatchObject({ role: "button", name: t("references.picker.thread.replyPlaceholder") });
    await app.press(card("review-cards-thread-base", "reply-open"));
    await app.waitFor(card("review-cards-thread-base", "reply-form"));
    expect(app.accessibility(card("review-cards-thread-base", "reply-send"))?.disabled).toBe(true);
    await pressDisabled(app, card("review-cards-thread-base", "reply-send"));
    expect(probeCount(app, "review-cards-thread-base:reply")).toBe(0);
    await app.type(card("review-cards-thread-base", "reply-input-field"), "Added the test");
    expect(app.accessibility(card("review-cards-thread-base", "reply-send"))?.disabled).toBe(false);
    await app.press(card("review-cards-thread-base", "reply-send"));
    expect(probeCount(app, "review-cards-thread-base:reply")).toBe(1);
    await app.waitFor(card("review-cards-thread-base", "reply-open"));
    expect(app.count(card("review-cards-thread-base", "reply-form"))).toBe(0);
  });

  test("a reply of only spaces is not sent", async () => {
    const app = await openUnit("review-cards");
    await app.press(card("review-cards-thread-base", "reply-open"));
    await app.type(card("review-cards-thread-base", "reply-input-field"), "   ");
    expect(app.accessibility(card("review-cards-thread-base", "reply-send"))?.disabled).toBe(true);
    await pressDisabled(app, card("review-cards-thread-base", "reply-send"));
    expect(probeCount(app, "review-cards-thread-base:reply")).toBe(0);
  });

  test("cancel closes the reply field without sending", async () => {
    const app = await openUnit("review-cards");
    await app.press(card("review-cards-thread-base", "reply-open"));
    await app.press(card("review-cards-thread-base", "reply-cancel"));
    await app.waitFor(card("review-cards-thread-base", "reply-open"));
    expect(probeCount(app, "review-cards-thread-base:reply")).toBe(0);
  });

  test("Escape in the reply field closes it", async () => {
    const app = await openUnit("review-cards");
    await app.press(card("review-cards-thread-base", "reply-open"));
    await app.type(card("review-cards-thread-base", "reply-input-field"), "draft");
    await app.keyboard.press("escape");
    await app.waitFor(card("review-cards-thread-base", "reply-open"));
    expect(probeCount(app, "review-cards-thread-base:reply")).toBe(0);
  });

  test("Cmd or Ctrl+Enter in the reply field sends it", async () => {
    const app = await openUnit("review-cards");
    await app.press(card("review-cards-thread-base", "reply-open"));
    await app.type(card("review-cards-thread-base", "reply-input-field"), "Added the test");
    await app.keyboard.press("mod+enter");
    expect(probeCount(app, "review-cards-thread-base:reply")).toBe(1);
    await app.waitFor(card("review-cards-thread-base", "reply-open"));
  });

  test("while a reply is in flight cancel and send are disabled", async () => {
    const app = await openUnit("review-cards");
    await app.press(card("review-cards-thread-hanging", "reply-open"));
    await app.type(card("review-cards-thread-hanging", "reply-input-field"), "Added the test");
    await app.press(card("review-cards-thread-hanging", "reply-send"));
    expect(probeCount(app, "review-cards-thread-hanging:reply")).toBe(1);
    expect(app.accessibility(card("review-cards-thread-hanging", "reply-send"))?.disabled).toBe(true);
    expect(app.accessibility(card("review-cards-thread-hanging", "reply-cancel"))?.disabled).toBe(true);
    await pressDisabled(app, card("review-cards-thread-hanging", "reply-send"));
    expect(probeCount(app, "review-cards-thread-hanging:reply")).toBe(1);
  });
});
