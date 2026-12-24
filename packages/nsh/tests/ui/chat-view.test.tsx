import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import {
  chatViewCurrentSession,
  chatViewErrorState,
  chatViewFailedSession,
  chatViewStates,
  chatViewSwitchID,
} from "../../src/ui/chat-view.states";
import { t } from "../../src/lib/i18n";
import interactions from "../../units/chat-view/interactions.json";
import reactDark from "../../units/chat-view/react.dark.layout.json";
import reactLight from "../../units/chat-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const referenceNode = (nodes: ReferenceNode[], id: string) => {
  const node = nodes.find((entry) => entry.testID === id);
  if (!node) throw new Error(`React did not render ${id}`);
  return node;
};

const compact = (text: string) => text.replace(/\s+/g, "");

describe("ChatView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, fill and text in ${scheme}`, async () => {
      const app = await openUnit("chat-view", { colorScheme: scheme });
      await app.waitUntil(() => app.shows(`id:${chatViewSwitchID}`));
      const error = referenceNode(react.nodes, chatViewErrorState.id);
      expect(error.text).toContain(chatViewFailedSession);
      const texts = compact(app.texts().join(""));
      for (const { id } of chatViewStates) {
        const expected = referenceNode(react.nodes, id);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
        if (expected.text) expect(texts).toContain(compact(expected.text));
      }
    });
  }

  test("registers no parent navigation when the current session has no parent", async () => {
    const app = await openUnit("chat-view");
    const parent = "chat-view-loading-read-only:parent";
    await app.waitUntil(() => probeCount(app, `${parent}:unavailable`) > 0);
    expect(probeCount(app, `${parent}:unavailable`)).toBe(1);
    expect(probeCount(app, `${parent}:available`)).toBe(0);
  });

  for (const lateFolder of ["chats", "archive"]) {
    test(`a pinned chat opens once its folder becomes known: ${lateFolder}`, async () => {
      const app = await openUnit("chat-view", {}, { lateFolder });
      const empty = `text:${t("chat.emptyState.startNewChat")}`;
      await app.waitFor(empty);
      await app.press("id:chat-view-folder-arrives");
      await app.waitUntil(() => app.count(empty) === 0);
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit("chat-view");
      const button = `id:${chatViewSwitchID}`;
      const emptyLabel = referenceNode(reactLight.nodes, "chat-view-empty").text?.trim();
      if (!emptyLabel) throw new Error("React did not render the empty chat label");
      const emptyCount = () => app.texts().filter((text) => text.trim() === emptyLabel).length;
      await app.waitUntil(() => app.texts().join("").includes(chatViewFailedSession));
      const previouslyEmpty = emptyCount();
      expect(previouslyEmpty).toBeGreaterThan(0);
      expect(app.shows(`id:${interaction.from}`)).toBe(true);
      expect(app.texts().join("")).not.toContain(chatViewCurrentSession);
      expect(app.accessibility(button)?.role).toBe("button");
      expect(app.accessibility(button)?.name).toBe(referenceNode(reactLight.nodes, chatViewSwitchID).text);
      expect(app.enabled(button)).toBe(true);

      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) {
          const selector = `id:${step.waitFor}`;
          await app.waitUntil(() => app.shows(selector));
        }
      }

      await app.waitUntil(() => emptyCount() === previouslyEmpty + 1);
      expect(app.texts().join("")).not.toContain(chatViewFailedSession);
      expect(app.shows(`id:${interaction.from}`)).toBe(false);
      expect(app.accessibility(button)?.disabled).toBe(true);
      await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, chatViewSwitchID)).toBe(1);
    });
  }
});
