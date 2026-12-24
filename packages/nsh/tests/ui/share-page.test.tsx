import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { sharePageStates } from "../../src/ui/share-page.states";
import reactDark from "../../units/share-page/react.dark.layout.json";
import reactLight from "../../units/share-page/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const open = (state: string) => openUnit("share-page", {}, { state });

describe("SharePage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws the React message layout in ${scheme}`, async () => {
      const app = await openUnit("share-page", { colorScheme: scheme });
      for (const id of ["share-message", "share-message-title", "share-message-field", "share-message-send"]) {
        const node = react.nodes.find((entry: { testID: string | null }) => entry.testID === id);
        if (!node) throw new Error(`Missing React layout for ${id}`);
        expectReactBox({ id: node?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: node?.testID, height: node.bounds.height, fill: node.background });
      }
      expectReactTexts(app, react.nodes);
    });
  }

  test("each page format draws and sent or read-only pages cannot submit", async () => {
    for (const state of sharePageStates) {
      const app = await open(state.id);
      expect(app.count(`id:${state.id}`)).toBe(1);
      if (!state.page.expectAnswer || state.sent !== undefined) expect(app.count(`id:${state.id}-send`)).toBe(0);
    }
  });

  test("a message submits the reply and summary, then freezes the answer", async () => {
    const app = await open("share-message");
    const send = app.accessibility("id:share-message-send");
    expect({ role: send?.role, name: send?.name, disabled: send?.disabled }).toEqual({ role: "button", name: t("chat.uiBlock.send"), disabled: true });
    await app.type("id:share-message-field", "Ready to ship.");
    await app.press("id:share-message-send");
    await app.waitUntil(() => Boolean(app.storage()["share-answer"]));
    expect(JSON.parse(app.storage()["share-answer"])).toEqual({ data: { reply: "Ready to ship." }, summary: "Ready to ship." });
    await app.waitFor("id:share-message-reply");
    expect(app.count("id:share-message-field")).toBe(0);
  });

  test("a viewer-supplied answer appears and disables submission", async () => {
    const app = await open("share-message");
    await app.keyboard.press("ctrl+r");
    await app.waitFor("id:share-message-reply");
    expect(app.texts()).toContain("Answer from the viewer.");
    expect(app.count("id:share-message-send")).toBe(0);
    expect(app.storage()["share-answer"]).toBeUndefined();
  });

  test("a plan can reply with no comments or with the addressed step", async () => {
    const approved = await open("share-plan");
    await approved.press("id:share-plan-send");
    await approved.waitUntil(() => Boolean(approved.storage()["share-answer"]));
    expect(JSON.parse(approved.storage()["share-answer"])).toEqual({ data: { comments: [] }, summary: t("shareDocument.plan.looksGood") });
    const feedback = await open("share-plan");
    await feedback.press("id:share-plan-step-check-add");
    await feedback.type("id:share-plan-step-check-comment", "Check the package.");
    await feedback.press("id:share-plan-send");
    await feedback.waitUntil(() => Boolean(feedback.storage()["share-answer"]));
    expect(JSON.parse(feedback.storage()["share-answer"]).data).toEqual({ comments: [{ stepId: "check", text: "Check the package." }] });
  });

  test("a rejected submit keeps the reply editable", async () => {
    const app = await open("share-message-error");
    await app.type("id:share-message-error-field", "Retry me.");
    await app.press("id:share-message-error-send");
    await app.waitUntil(() => app.texts().includes("Send failed."));
    expect(app.accessibility("id:share-message-error-send")?.disabled).toBe(false);
    expect(app.count("id:share-message-error-field")).toBe(1);
    expect(app.storage()["share-answer"]).toBeUndefined();
  });
});
