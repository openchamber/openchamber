import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { referenceReviewsStates } from "../../src/ui/reference-reviews.states";
import reactDark from "../../units/reference-reviews/react.dark.layout.json";
import reactLight from "../../units/reference-reviews/react.light.layout.json";
import { expectReactTexts } from "../helpers/react-text";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "reference-reviews";
const OTHERS = "reference-reviews-others";
/** React writes a reviewer's state beside the icon for screen readers alone; here it is the icon's name. */
const REVIEWER_STATES = ["Approved", "Changes requested", "Awaiting review", "Dismissed"];

describe("ReferenceReviews", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`decisions, reviewer lists and rows are drawn where React draws them, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      const ids = referenceReviewsStates.flatMap((state) => [
        `${state.id}-decision`,
        `${state.id}-reviewers`,
        ...["alice", "bob", "carol", "dave", "viewer", "mona", "lisa"].flatMap((login) => [`${state.id}-${login}`, `${state.id}-${login}-actions`]),
      ]);
      for (const id of ids) {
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
    const app = await openUnit(UNIT);
    expectReactTexts(app, reactLight.nodes, REVIEWER_STATES);
  });

  test("the decision and the reviewers show under their labels", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const text of ["Review", "Reviews", "Changes requested", "Approved", "Review required"]) expect(texts).toContain(text);
    expect(app.count("id:reference-reviews-none-reviewers")).toBe(0);
  });

  test("a pull with no reviews but a reviewers control says none", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:reference-reviews-required-control")).toBe(1);
  });

  test("with the others mode a review by someone else has actions; your own review and a read-only view have none", async () => {
    const app = await openUnit(UNIT);
    expect(app.count(`id:${OTHERS}-alice-actions`)).toBe(1);
    expect(app.count(`id:${OTHERS}-bob-actions`)).toBe(1);
    expect(app.count(`id:${OTHERS}-viewer-actions`)).toBe(0);
    expect(app.count("id:reference-reviews-read-only-alice-actions")).toBe(0);
    expect(app.count("id:reference-reviews-linked-alice-actions")).toBe(0);
    expect(app.accessibility(`id:${OTHERS}-alice-actions`)?.name).toBe("Review actions");
    expect(app.accessibility(`id:${OTHERS}-alice-actions`)?.role).toBe("button");
  });

  test("dismissing asks for a reason; the reason is required and sent once", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${OTHERS}-alice-actions`);
    await app.press(`id:${OTHERS}-alice-dismiss`);
    expect(app.count(`id:${OTHERS}-dismiss-dialog`)).toBe(1);
    expect(app.texts()).toContain("A reason is required.");
    expect(app.accessibility(`id:${OTHERS}-dismiss-dialog-confirm`)?.disabled).toBe(true);
    await app.type("label:Why this review no longer counts", " Outdated after the rebase ");
    await app.press(`id:${OTHERS}-dismiss-dialog-confirm`);
    await app.waitUntil(() => probeCount(app, `${OTHERS}:onChanged`) === 1);
    expect(probeCount(app, `${OTHERS}:dismissReview:r1:Outdated after the rebase:`)).toBe(1);
    expect(app.count(`id:${OTHERS}-dismiss-dialog`)).toBe(0);
  });

  test("Cancel closes the dismiss dialog without writing", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${OTHERS}-bob-actions`);
    await app.press(`id:${OTHERS}-bob-dismiss`);
    await app.press(`id:${OTHERS}-dismiss-dialog-cancel`);
    expect(app.count(`id:${OTHERS}-dismiss-dialog`)).toBe(0);
    expect(probeCount(app, `${OTHERS}:onChanged`)).toBe(0);
  });

  test("a dismissed review can be restored once where the provider allows it", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${OTHERS}-carol-actions`);
    await app.press(`id:${OTHERS}-carol-restore`);
    await app.waitUntil(() => probeCount(app, `${OTHERS}:dismissReview:r3::restore`) === 1);
  });

  test("with the own mode the viewer withdraws their approval at once, without a reason", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:reference-reviews-own-viewer-actions");
    await app.press("id:reference-reviews-own-viewer-withdraw");
    await app.waitUntil(() => probeCount(app, "reference-reviews-own:dismissReview:::") === 1);
    expect(app.count("id:reference-reviews-own-alice-actions")).toBe(0);
  });

  test("a failed write keeps the dialog open", async () => {
    const app = await openUnit(UNIT, {}, { failWrite: "true" });
    await app.press(`id:${OTHERS}-alice-actions`);
    await app.press(`id:${OTHERS}-alice-dismiss`);
    await app.type("label:Why this review no longer counts", "Stale");
    await app.press(`id:${OTHERS}-dismiss-dialog-confirm`);
    await app.waitUntil(() => probeCount(app, `${OTHERS}:dismissReview:r1:Stale:`) === 1);
    expect(app.count(`id:${OTHERS}-dismiss-dialog`)).toBe(1);
    expect(probeCount(app, `${OTHERS}:onChanged`)).toBe(0);
  });
  test("a dismissal newer than an approval offers only the restore, an approval newer than a dismissal only the dismiss", async () => {
    const app = await openUnit(UNIT);
    await app.press("id:reference-reviews-history-mona-actions");
    await app.waitFor("id:reference-reviews-history-mona-restore");
    expect(app.count("id:reference-reviews-history-mona-dismiss")).toBe(0);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count("id:reference-reviews-history-mona-restore") === 0);
    await app.press("id:reference-reviews-history-lisa-actions");
    await app.waitFor("id:reference-reviews-history-lisa-dismiss");
    expect(app.count("id:reference-reviews-history-lisa-restore")).toBe(0);
  });

  test("an account the host refuses, no viewer, or no dismissal mode offers no action", async () => {
    const app = await openUnit(UNIT);
    for (const state of ["refused", "no-viewer", "no-mode"]) {
      for (const login of ["alice", "bob", "carol"]) {
        expect({ state, login, actions: app.count(`id:reference-reviews-${state}-${login}-actions`) }).toEqual({ state, login, actions: 0 });
      }
      expect(app.count(`id:reference-reviews-${state}-alice`)).toBe(1);
    }
  });

  test("requested reviewers stay listed when their reviews could not be read, and None is not said", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:reference-reviews-unread-alice")).toBe(1);
    expect(app.count("id:reference-reviews-unread-bob")).toBe(1);
    expect(app.count("id:reference-reviews-unread-alice-actions")).toBe(0);
    expect(app.texts().filter((text) => text === t("sourceBoard.meta.none"))).toHaveLength(1);
  });

  test("Escape closes the dismiss dialog without writing", async () => {
    const app = await openUnit(UNIT);
    await app.press(`id:${OTHERS}-alice-actions`);
    await app.press(`id:${OTHERS}-alice-dismiss`);
    await app.waitFor(`id:${OTHERS}-dismiss-dialog`);
    await app.keyboard.press("escape");
    await app.waitUntil(() => app.count(`id:${OTHERS}-dismiss-dialog`) === 0);
    expect(probeCount(app, `${OTHERS}:onChanged`)).toBe(0);
  });

  test("the review menu opens and stays open while the board refreshes the details around it", async () => {
    const app = await openUnit(UNIT, {}, { preview: OTHERS });
    await app.press("role:button[Review actions] >> nth=0");
    await app.waitFor("text:Dismiss review");
    const passes = probeCount(app, "preview:pass");
    await app.waitUntil(() => probeCount(app, "preview:pass") > passes + 3);
    await app.press("text:Dismiss review");
    await app.waitFor("text:A reason is required.");
    await app.keyboard.press("escape");
    await app.waitFor("text:A reason is required.", { state: "gone" });
    expect(probeCount(app, `${OTHERS}:onChanged`)).toBe(0);
  });
});
