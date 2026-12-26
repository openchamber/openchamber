import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { REVIEW_PENDING_STATE } from "../../harness/fixtures/review-submit-button";
import { reviewSubmitStates } from "../../src/ui/review-submit-button.states";
import reactDark from "../../units/review-submit-button/react.dark.layout.json";
import reactLight from "../../units/review-submit-button/react.light.layout.json";
import { t } from "../../src/lib/i18n";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const UNIT = "review-submit-button";
const states = [...reviewSubmitStates];

describe("ReviewSubmitForm and ReviewSubmitButton", () => {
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
      // React's id is on the field itself, NSH's on the card around it.
      expectHeightsAndFills(app, react, react.nodes.flatMap(({ testID }: { testID: string | null }) => testID && !testID.endsWith("-body") ? [testID] : []));
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a host with reviews keeps sending and the verdicts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    expect(texts).toContain("Send 2 comments");
    expect(texts).toContain("Send comment");
    expect(app.count("id:review-form-verdict-approve")).toBe(1);
    expect(app.count("id:review-form-verdict-discard")).toBe(1);
    expect(app.count("id:review-form-verdict-body")).toBe(1);
    expect(app.accessibility("id:review-form-verdict-request-changes")?.disabled).toBe(true);
  });

  test("the send button waits with a spinner and takes no second press", async () => {
    const app = await openUnit(UNIT);
    const send = `id:${REVIEW_PENDING_STATE}-send`;
    await app.press(send);
    expect(probeCount(app, `${REVIEW_PENDING_STATE}:submit:comment:`)).toBe(1);
    expect(app.accessibility(send)?.disabled).toBe(true);
    await pressDisabled(app, send);
    expect(probeCount(app, `${REVIEW_PENDING_STATE}:submit:comment:`)).toBe(1);
    expect(app.accessibility(`id:${REVIEW_PENDING_STATE}-approve`)?.disabled).toBe(true);
  });

  test("a sent review closes the form once", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:review-form-verdict-approve");
    await app.waitUntil(() => probeCount(app, "review-form-verdict:done") === 1);
    expect(probeCount(app, "review-form-verdict:submit:approve:")).toBe(1);
  });

  test("a summary enables Request changes and goes with the verdict", async () => {
    const app = await openUnit(UNIT);
    await app.type("id:review-form-no-draft-body", "Rename the helper");
    expect(app.accessibility("id:review-form-no-draft-send")?.disabled).toBe(false);
    expect(app.accessibility("id:review-form-no-draft-request-changes")?.disabled).toBe(false);
    await app.press("id:review-form-no-draft-request-changes");
    await app.waitUntil(() => probeCount(app, "review-form-no-draft:submit:request-changes:Rename the helper") === 1);
  });

  test("with no drafts and no summary there is nothing to send", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:review-form-no-draft-send")?.disabled).toBe(true);
    expect(app.count("id:review-form-no-draft-hint")).toBe(0);
    expect(app.count("id:review-form-no-draft-discard")).toBe(0);
  });

  test("discarding asks first and discards only on confirmation", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:review-form-verdict-discard");
    await app.waitFor("id:review-form-verdict-confirm-popup");
    expect(app.texts()).toContain("Your 2 unsent comments will be deleted.");
    await app.press("id:review-form-verdict-confirm-decline");
    expect(probeCount(app, "review-form-verdict:discard")).toBe(0);
    await app.press("id:review-form-verdict-discard");
    await app.waitFor("id:review-form-verdict-confirm-action");
    await app.press("id:review-form-verdict-confirm-action");
    await app.waitUntil(() => probeCount(app, "review-form-verdict:discard") === 1);
    await app.waitUntil(() => probeCount(app, "review-form-verdict:done") === 1);
  });

  test("the author has no verdicts unless the host lets authors review", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:review-form-author-approve")).toBe(0);
    expect(app.count("id:review-form-author-send")).toBe(1);
    expect(app.count("id:review-form-author-can-approve")).toBe(1);
  });

  test("a vote host sends votes instead of verdicts", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:review-form-votes-approve")).toBe(0);
    expect(app.accessibility("id:review-form-votes-send")?.disabled).toBe(false);
    await app.press("id:review-form-votes-send");
    await app.waitUntil(() => probeCount(app, "review-form-votes:submit:votes:") === 1);
  });

  test("a draft-only host keeps the draft and its discard, without send or verdicts", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:review-form-draft-only-send")).toBe(0);
    expect(app.count("id:review-form-draft-only-approve")).toBe(0);
    expect(app.count("id:review-form-draft-only-request-changes")).toBe(0);
    expect(app.count("id:review-form-draft-only-discard")).toBe(1);
    expect(app.count("id:review-form-draft-only-body")).toBe(0);
    expect(app.count("id:review-form-denied-discard")).toBe(0);
  });

  test("a failed read and a truncated review say so", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("This review couldn't be read. What you see may be out of date.");
    expect(app.texts()).toContain("Some threads are too many to show here.");
  });

  test("the trigger shows when there is something to review and opens the form", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:review-button-drafts")?.name).toBe("Review · 2");
    expect(app.accessibility("id:review-button-empty")?.name).toBe("Review");
    expect(app.count("id:review-button-hidden")).toBe(0);
    expect(app.count("id:review-button-denied")).toBe(0);
    expect(app.count("id:review-button-read-failed")).toBe(1);
    await app.press("id:review-button-drafts");
    await app.waitFor("id:review-button-drafts-form");
    await app.keyboard.press("escape");
    await app.waitFor("id:review-button-drafts-form", { state: "gone" });
  });

  test("the summary field is named by its placeholder, and the popup's trigger is a button", async () => {
    const app = await openUnit(UNIT);
    expect(JSON.stringify(app.accessibility("id:review-form-verdict-body"))).toContain(t("review.submit.placeholder"));
    expect(app.accessibility("id:review-button-drafts")?.role).toBe("button");
    expect(app.accessibility("id:review-form-verdict-request-changes")?.disabled).toBe(true);
  });
});
