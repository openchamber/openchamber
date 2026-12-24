import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { authoredSharePageStates, SHARE_SEND_FAILURE } from "../../src/ui/authored-share-page.states";
import reactDark from "../../units/authored-share-page/react.dark.layout.json";
import reactLight from "../../units/authored-share-page/react.light.layout.json";
import { expectReactTexts } from "../helpers/react-text";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const PARTS = ["title", "text", "form", "reply", "field", "hint", "steps", "send", "send-status", "step-s1", "step-s2", "step-db", "step-s1-detail", "step-s1-add"];
const LINES: readonly (readonly [RegExp, number])[] = [[/-title$/, 28], [/-hint$/, 20], [/-detail$/, 23], [/-step-[^-]+$/, 24]];
const ids = authoredSharePageStates.flatMap((state) => [state.id, ...PARTS.map((name) => `${state.id}-${name}`)]);

describe("AuthoredSharePage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every page and part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("authored-share-page", { colorScheme: scheme });
      const drawn = (id: string) => react.nodes.some(({ testID }) => testID === id);
      // Each text wraps at its own line height; a step grows by its title and detail, the steps and the page by what is in them.
      const height = (id: string): number => {
        const inside = authoredSharePageStates.some((state) => state.id === id) ? ["title", "hint", "steps"]
          : id.endsWith("-steps") ? ["s1", "s2", "db"]
          : /-step-[^-]+$/.test(id) ? ["detail"] : [];
        const base = id.replace(/-steps$/, "-step");
        const line = LINES.find(([name]) => name.test(id))?.[1];
        return expectReactHeightAroundLines(app, react.nodes, id, {
          lines: line ? [line] : [],
          inside: inside.map((part) => `${base}-${part}`).filter(drawn).map(height),
        });
      };
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        // React keeps an empty status line of no width; there is nothing to see, and NSH draws no box for it.
        if (!expected || expected.bounds.width === 0) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        height(id);
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("authored-share-page");
    expectReactTexts(app, reactLight.nodes);
  });

  test("an empty reply cannot be sent; a reply is sent once with itself as the summary", async () => {
    const app = await openUnit("authored-share-page");
    expect(app.enabled("id:share-message-send")).toBe(false);
    await app.type("id:share-message-field", "  Sushi, at noon ");
    await app.press("id:share-message-send");
    expect(probeCount(app, "share-message:send:Sushi, at noon")).toBe(1);
  });

  test("a sent reply shows instead of the form, and without a sender there is no form", async () => {
    const app = await openUnit("authored-share-page");
    expect(app.count("id:share-message-sent-form")).toBe(0);
    expect(app.texts().join("\n")).toContain("Sushi, at noon.\nI will book it.");
    expect(app.texts()).toContain(t("chat.uiBlock.sent"));
    expect(app.count("id:share-message-readonly-form")).toBe(0);
    expect(app.count("id:share-message-readonly-title")).toBe(0);
  });

  test("a plan with no comments sends as approved", async () => {
    const app = await openUnit("authored-share-page");
    expect(app.accessibility("id:share-plan-send")?.name).toBe(t("shareDocument.plan.looksGood"));
    await app.press("id:share-plan-send");
    expect(probeCount(app, `share-plan:send:${t("shareDocument.plan.looksGood")}`)).toBe(1);
  });

  test("adding a comment on a step turns the send into feedback with only that step", async () => {
    const app = await openUnit("authored-share-page");
    await app.press("id:share-plan-step-db-add");
    await app.waitFor("id:share-plan-step-db-comment");
    await app.type("id:share-plan-step-db-comment", "Not before Friday");
    expect(app.accessibility("id:share-plan-send")?.name).toBe(t("shareDocument.plan.sendFeedback"));
    await app.press("id:share-plan-send");
    expect(probeCount(app, `share-plan:send:${t("shareDocument.plan.summaryOne", { step: 3, excerpt: "Not before Friday" })}`)).toBe(1);
  });

  test("a failed send shows the failure under the button and keeps the reply", async () => {
    const app = await openUnit("authored-share-page");
    await app.type("id:share-message-failing-field", "Sushi");
    await app.press("id:share-message-failing-send");
    await app.waitUntil(() => app.accessibility("id:share-message-failing-send-status")?.name === SHARE_SEND_FAILURE);
    expect(app.enabled("id:share-message-failing-send")).toBe(true);
    expect(app.count("id:share-message-failing-reply")).toBe(0);
  });

  test("while a plan answer is sending, the button and the steps take no input", async () => {
    const app = await openUnit("authored-share-page");
    await app.press("id:share-plan-pending-send");
    await app.waitUntil(() => !app.enabled("id:share-plan-pending-send"));
    expect(probeCount(app, `share-plan-pending:send:${t("shareDocument.plan.looksGood")}`)).toBe(1);
    expect(app.count("id:share-plan-pending-step-s1-add")).toBe(0);
  });

  test("every step offers a comment, and a comment of only spaces still approves the plan", async () => {
    const app = await openUnit("authored-share-page");
    for (const step of ["s1", "s2", "db"]) expect(app.accessibility(`id:share-plan-step-${step}-add`)?.name).toBe(t("shareDocument.plan.addComment"));
    await app.press("id:share-plan-step-s2-add");
    await app.waitFor("id:share-plan-step-s2-comment");
    expect(app.accessibility("id:share-plan-step-s2-comment-field")?.label).toBe(t("shareDocument.plan.commentLabel", { number: 2 }));
    await app.type("id:share-plan-step-s2-comment-field", "   ");
    expect(app.accessibility("id:share-plan-send")?.name).toBe(t("shareDocument.plan.looksGood"));
  });

  test("a sent plan shows its comments read-only and says it was sent", async () => {
    const app = await openUnit("authored-share-page");
    expect(app.count("id:share-plan-commented-step-db-sent-comment")).toBe(1);
    expect(app.count("id:share-plan-commented-step-s1-add")).toBe(0);
    expect(app.count("id:share-plan-commented-hint")).toBe(0);
    expect(app.count("id:share-plan-approved-approved")).toBe(1);
    expect(app.count("id:share-plan-readonly-send")).toBe(0);
  });
});
