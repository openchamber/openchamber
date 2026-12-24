import { expectReactBox, matchesReactHeight } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { uiBlockKey } from "@/components/chat/uiBlocks/answer";
import type { UiBlockReplyAnswerData } from "@/components/chat/uiBlocks/answer";

import { PROBE_KEY } from "../../harness/probe";
import { invalidReplyCode, replyDirectory, replyUiBlockStates, restoredReplyValue } from "../../src/ui/reply-ui-block.states";
import interactions from "../../units/reply-ui-block/interactions.json";
import reactDark from "../../units/reply-ui-block/react.dark.layout.json";
import reactLight from "../../units/reply-ui-block/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "reply-ui-block";
const frame = (state: string) => `id:${unit}-${state}`;
const control = (state: string, label: string) => `${frame(state)} >> label:${label}`;

function expectAnswer(app: App, stateName: string, answer: UiBlockReplyAnswerData, text: string) {
  const state = replyUiBlockStates.find(({ id }) => id === `${unit}-${stateName}`);
  if (!state?.props.reply) throw new Error(`Missing reply state: ${stateName}`);
  const calls = (app.storage()[PROBE_KEY] ?? "").split("\n")
    .filter((entry) => entry.startsWith("{"))
    .map((entry) => JSON.parse(entry));
  expect(calls).toContainEqual({
    target: { ...state.props.reply, directory: replyDirectory, block: uiBlockKey(state.props.code) },
    answer,
    text,
  });
}

describe("ReplyUiBlock", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of replyUiBlockStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing reference frame: ${id}`);
        expectReactBox({
          id,
          height: app.layout(`id:${id}`)?.height,
          fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
        }, { id, height: expected.bounds.height, fill: expected.background });
      }
    });
  }

  test("shows React's texts and leaves an empty streaming block empty", async () => {
    const app = await openUnit(unit);
    const expected = reactLight.nodes.flatMap((node: { text?: string | null }) => node.text?.trim() ? [node.text] : []);
    expect(expected.length).toBeGreaterThan(0);
    for (const text of expected) expect(app.texts()).toContain(text);
    expect(matchesReactHeight(app.layout(frame("empty"))?.height, 0)).toBe(true);
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit);
      for (const step of steps) await app.keyboard.press(step.key.toLowerCase());

      switch (id) {
        case "reply-ui-block-sent-by-keyboard":
          await app.waitUntil(() => probeCount(app, `${unit}-ready`) === 1);
          await app.waitFor(`${frame("ready")} >> text:Sent`);
          expectAnswer(app, "ready", { picks: [{ button: "Confirm reply", value: "plan" }], values: {}, skipped: [] },
            "The user answered the UI block in your previous reply:\n- plan: Confirm reply");
          expect(app.accessibility(control("ready", "Confirm reply"))).toMatchObject({ role: "button", pressed: "true", disabled: true });
          break;
        case "reply-ui-block-delivery-error":
          await app.waitFor(`${frame("retry")} >> text:Not sent. Try again.`);
          expect(probeCount(app, `${unit}-retry`)).toBe(1);
          await app.press(control("retry", "Retry reply"));
          expect(app.shows(`${frame("retry")} >> text:Not sent. Try again.`)).toBe(true);
          expect(probeCount(app, `${unit}-retry`)).toBe(1);
          await app.press(control("retry", "Retry reply"));
          await app.waitFor(`${frame("retry")} >> text:Sent`);
          expect(probeCount(app, `${unit}-retry`)).toBe(2);
          break;
        case "reply-ui-block-delivery-in-flight":
          await app.waitUntil(() => probeCount(app, `${unit}-pending`) === 1);
          expect(app.accessibility(control("pending", "Send reply"))).toMatchObject({ role: "button", disabled: true });
          await expect(app.press(control("pending", "Send reply"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, `${unit}-pending`)).toBe(1);
          break;
        case "reply-ui-block-source-open":
          expect(app.accessibility(control("invalid", "Source"))).toMatchObject({ role: "button", expanded: true });
          expect(app.texts()).toContain(invalidReplyCode);
          await app.press(control("invalid", "Source"));
          expect(app.accessibility(control("invalid", "Source"))?.expanded).toBe(false);
          expect(app.texts()).not.toContain(invalidReplyCode);
          break;
        default:
          throw new Error(`Missing assertions for ${id}`);
      }
    });
  }

  test("does not submit without a settled, located and unanswered reply", async () => {
    const app = await openUnit(unit);
    for (const [stateName, label] of [
      ["no-reply", "Reply unavailable"], ["no-directory", "Directory unavailable"],
      ["streaming", "Streaming reply"], ["answered", "Previous reply"],
    ]) {
      const button = control(stateName, label);
      expect(app.accessibility(button)).toMatchObject({ role: "button", name: label, disabled: true });
      await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${unit}-${stateName}`)).toBe(0);
    }
    expect(app.accessibility(control("answered", "Previous reply"))?.pressed).toBe("true");
    expect(app.shows(`${frame("answered")} >> text:Sent`)).toBe(true);
  });

  test("restores and sends the draft only on its original runtime", async () => {
    const app = await openUnit(unit, {}, { draftScopeProof: "true" });
    const send = control("restored", "Send");
    expect(app.accessibility(control("restored", "Review comment"))?.name).toBe("Review comment");
    expect(app.accessibility(send)).toMatchObject({ role: "button", name: "Send", disabled: false });
    await app.host.send("reply-ui-block:switch-runtime");
    expect(app.accessibility(send)?.disabled).toBe(true);
    await expect(app.press(send)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${unit}-restored`)).toBe(0);
    await app.host.send("reply-ui-block:switch-runtime");
    expect(app.accessibility(send)?.disabled).toBe(false);
    await app.press(send);
    await app.waitFor(`${frame("restored")} >> text:Sent`);
    expect(probeCount(app, `${unit}-restored`)).toBe(1);
    expectAnswer(app, "restored", { picks: [], values: { note: restoredReplyValue }, skipped: [] },
      `The user answered the UI block in your previous reply:\n- Review comment: ${restoredReplyValue}`);
    expect(app.count(send)).toBe(0);
  });
});
