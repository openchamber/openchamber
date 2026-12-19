import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { assistantMessageActionButtonsStates } from "../../src/ui/assistant-message-action-buttons.states";
import reactDark from "../../units/assistant-message-action-buttons/react.dark.layout.json";
import reactLight from "../../units/assistant-message-action-buttons/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ALL = "assistant-message-action-buttons-all";
const parts = assistantMessageActionButtonsStates.flatMap((state) => [`${state.id}-review-transfer`, `${state.id}-share-image`, `${state.id}-tts`]);

describe("AssistantMessageActionButtons", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every button is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("assistant-message-action-buttons", { colorScheme: scheme });
      for (const id of parts) {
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

  test("the mini chat keeps only copy and link", async () => {
    const app = await openUnit("assistant-message-action-buttons");
    const mini = "assistant-message-action-buttons-mini";
    expect(app.count(`id:${mini}-review-transfer`)).toBe(0);
    expect(app.count(`id:${mini}-share-image`)).toBe(0);
    expect(app.count(`id:${mini}-tts`)).toBe(0);
  });

  test("review transfer is named by its action and runs once", async () => {
    const app = await openUnit("assistant-message-action-buttons");
    expect(app.accessibility(`id:${ALL}-review-transfer`)?.label).toBe("Move to review");
    await app.press(`id:${ALL}-review-transfer`);
    expect(probeCount(app, `${ALL}:review`)).toBe(1);
  });

  test("save as image runs once", async () => {
    const app = await openUnit("assistant-message-action-buttons");
    await app.press(`id:${ALL}-share-image`);
    expect(probeCount(app, `${ALL}:share`)).toBe(1);
  });

  test("without copyable text the actions are disabled and read aloud is gone", async () => {
    const app = await openUnit("assistant-message-action-buttons");
    const empty = "assistant-message-action-buttons-no-text";
    expect(app.accessibility(`id:${empty}-review-transfer`)?.disabled).toBe(true);
    expect(app.accessibility(`id:${empty}-share-image`)?.disabled).toBe(true);
    expect(app.count(`id:${empty}-tts`)).toBe(0);
    await app.press(`id:${empty}-share-image`).catch(() => undefined);
    expect(probeCount(app, `${empty}:share`)).toBe(0);
  });

  test("read aloud plays the text once, and stops while playing", async () => {
    const app = await openUnit("assistant-message-action-buttons");
    expect(app.accessibility(`id:${ALL}-tts`)?.label).toBe(t("chat.messageBody.tts.readAloud"));
    await app.press(`id:${ALL}-tts`);
    expect(probeCount(app, `${ALL}:play:Read this answer aloud.`)).toBe(1);
    const playing = await openUnit("assistant-message-action-buttons", {}, { playing: "1" });
    expect(playing.accessibility(`id:${ALL}-tts`)?.label).toBe(t("chat.messageBody.tts.stopSpeaking"));
    await playing.press(`id:${ALL}-tts`);
    expect(probeCount(playing, `${ALL}:stop`)).toBe(1);
  });

  test("the read aloud tooltip names the voice provider", async () => {
    const app = await openUnit("assistant-message-action-buttons");
    await app.hover(`id:${ALL}-tts`);
    await app.waitUntil(() => app.shows(`id:${ALL}-tts-tooltip`));
    expect(app.texts()).toContain(t("chat.messageBody.tts.readAloudWithProvider", { provider: "OpenAI" }));
  });
});
