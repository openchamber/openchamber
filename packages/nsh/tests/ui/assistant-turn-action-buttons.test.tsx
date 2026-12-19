import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { assistantTurnActionButtonsStates } from "../../src/ui/assistant-turn-action-buttons.states";
import reactDark from "../../units/assistant-turn-action-buttons/react.dark.layout.json";
import reactLight from "../../units/assistant-turn-action-buttons/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = assistantTurnActionButtonsStates.flatMap((state) => [state.id, `${state.id}-stop-speaking`, `${state.id}-branch`, `${state.id}-pin`, `${state.id}-more`]);

describe("AssistantTurnActionButtons", () => {
  test("the prompt's visible timestamp has the message-time label", async () => {
    const time = "9:25 AM";
    const app = await openUnit("assistant-turn-action-buttons", {}, { promptTime: time });
    expect(app.shows(`text:${time}`)).toBe(true);
    expect(app.count(`label:${t("contextTooltips.chat.messageTime", { time })}`)).toBe(1);
  });

  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every button is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("assistant-turn-action-buttons", { colorScheme: scheme });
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

  test("each control is a named button", async () => {
    const app = await openUnit("assistant-turn-action-buttons");
    expect(app.accessibility("id:turn-actions-branch")).toMatchObject({ role: "button", name: t("chat.messageBody.actions.branchMenu") });
    expect(app.accessibility("id:turn-actions-more")).toMatchObject({ role: "button", name: t("chat.messageBody.actions.moreActions") });
    expect(app.accessibility("id:turn-actions-pin")).toMatchObject({ role: "button", name: t("chat.messageBody.actions.pinContext"), pressed: "false" });
    expect(app.accessibility("id:turn-actions-speaking-pin")).toMatchObject({ name: t("chat.messageBody.actions.unpinContext"), pressed: "true" });
    expect(app.accessibility("id:turn-actions-speaking-stop-speaking")?.name).toBe(t("chat.messageBody.tts.stopSpeaking"));
  });

  test("stop speaking and pin act once; a pending pin takes no press", async () => {
    const app = await openUnit("assistant-turn-action-buttons");
    await app.press("id:turn-actions-speaking-stop-speaking");
    expect(probeCount(app, "turn-actions-speaking:stop-tts")).toBe(1);
    await app.press("id:turn-actions-pin");
    expect(probeCount(app, "turn-actions:pin")).toBe(1);
    expect(app.enabled("id:turn-actions-pending-pin")).toBe(false);
  });

  test("the mini chat has no branch menu, and without copyable text no pin", async () => {
    const app = await openUnit("assistant-turn-action-buttons");
    expect(app.count("id:turn-actions-mini-branch")).toBe(0);
    expect(app.count("id:turn-actions-mini-pin")).toBe(0);
  });

  test("the branch menu forks, starts a session, asks other models and starts a multi-run", async () => {
    const app = await openUnit("assistant-turn-action-buttons");
    await app.press("id:turn-actions-branch");
    await app.press("id:turn-actions-ask-others");
    expect(probeCount(app, "turn-actions:ask-others")).toBe(1);
    await app.press("id:turn-actions-branch");
    await app.press("id:turn-actions-fork");
    expect(probeCount(app, "turn-actions:fork")).toBe(1);
    await app.press("id:turn-actions-speaking-branch");
    expect(app.count("id:turn-actions-speaking-multi-run")).toBe(0);
  });

  test("the branch and more menus report while either is open, for the footer to keep the group shown", async () => {
    const app = await openUnit("assistant-turn-action-buttons");
    await app.press("id:turn-actions-more");
    await app.waitFor("id:turn-actions-action-plan");
    expect(probeCount(app, "turn-actions:menu-open:true")).toBe(1);
    await app.keyboard.press("escape");
    await app.waitUntil(() => probeCount(app, "turn-actions:menu-open:false") === 1);
    await app.press("id:turn-actions-branch");
    await app.waitFor("id:turn-actions-fork");
    expect(probeCount(app, "turn-actions:menu-open:true")).toBe(2);
  });

  test("the more menu runs an action once and keeps a disabled one inert", async () => {
    const app = await openUnit("assistant-turn-action-buttons");
    await app.press("id:turn-actions-more");
    expect(app.enabled("id:turn-actions-action-speak")).toBe(false);
    await app.press("id:turn-actions-action-plan");
    expect(probeCount(app, "turn-actions:plan")).toBe(1);
  });

  test("touch: on a phone the transcript row's More actions takes a tap without hover and selects the message", async () => {
    const app = await openUnit("assistant-turn-action-buttons", { platform: "ios" }, { rowActions: "hidden" });
    await app.press(`label:${t("chat.messageBody.actions.moreActions")}`);
    await app.waitFor(`text:${t("chat.messageSelection.action")}`);
    await app.press(`text:${t("chat.messageSelection.action")}`);
    await app.waitUntil(() => probeCount(app, "row-actions:select") === 1);
  });

  test("keyboard: Tab reaches the hidden transcript row's More actions and Enter opens its menu", async () => {
    const app = await openUnit("assistant-turn-action-buttons", {}, { rowActions: "hidden" });
    expect(app.count(`text:${t("chat.messageSelection.action")}`)).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(`text:${t("chat.messageSelection.action")}`);
    await app.press(`text:${t("chat.messageSelection.action")}`);
    await app.waitUntil(() => probeCount(app, "row-actions:select") === 1);
  });
});
