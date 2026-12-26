import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";
import type { App, OpenOptions } from "nsh/test";

import { relayConflictNoticeInteractionStates as scenes, relayConflictNoticeStates } from "../../src/ui/relay-conflict-notice.states";
import interactions from "../../units/relay-conflict-notice/interactions.json";
import reactDark from "../../units/relay-conflict-notice/react.dark.layout.json";
import reactLight from "../../units/relay-conflict-notice/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "relay-conflict-notice";
const base = `${unit}-base`;
const waiting = `${unit}-before-busy`;
const failing = `${unit}-before-failure`;
const popup = `id:${base}-confirm-popup`;
const feedback = `id:${unit}-feedback`;

// The fixture draws only once its language has loaded, after openUnit has measured it, and frames below the viewport
// are left out. Open tall enough for every frame and wait for the last one.
const VIEWPORT_HEIGHT = 2000;

async function openNotice(options: Omit<OpenOptions, "host"> = {}) {
  const app = await openUnit(unit, { height: VIEWPORT_HEIGHT, ...options });
  for (const { id, status } of relayConflictNoticeStates) if (status === "conflict") await app.waitFor(`id:${id}-action`);
  return app;
}

async function play(app: App, id: (typeof scenes)[keyof typeof scenes]) {
  const interaction = interactions.find((item) => item.id === id);
  if (!interaction) throw new Error(`Missing interaction: ${id}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) {
      await app.waitFor(`id:${step.press}`);
      await app.press(`id:${step.press}`);
    } else if ("hover" in step && step.hover) {
      await app.waitFor(`id:${step.hover}`);
      await app.hover(`id:${step.hover}`);
    } else if ("waitFor" in step && step.waitFor) {
      await app.waitFor(`id:${step.waitFor}`);
    } else if ("key" in step && step.key) {
      await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
    }
  }
}

describe("RelayConflictNotice", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openNotice({ colorScheme: scheme, clock: {} });
      for (const { id, status } of relayConflictNoticeStates) {
        const frame = `${id}-frame`;
        if (!react.nodes.some((node: { testID: string | null }) => node.testID === frame)) throw new Error(`Missing React layout for ${frame}`);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (status !== "conflict") {
          expect(expected).toBeUndefined();
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expect(app.count(`id:${frame}`)).toBe(1);
        expect(app.count(`id:${id}`)).toBe(1);
        expect(app.count(`id:${id}-action`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });

    test(`hover and keyboard focus take the React hover fill, ${scheme}`, async () => {
      const button = `${base}-action`;
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === button)?.states?.hover?.background;
      if (!expected) throw new Error(`Missing React action hover fill for ${button}`);
      for (const scene of [scenes.hover, scenes.focus]) {
        const app = await openNotice({ colorScheme: scheme });
        await play(app, scene);
        expectReactBox({ id: button, hover: app.viewStyle(`id:${button}`)?.backgroundColor ?? null }, { id: button, hover: expected });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openNotice();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("polls after 30 seconds and keeps the last notice when the next read fails", async () => {
    const app = await openNotice({ clock: {} });
    const statusError = `${unit}-status-error`;
    expect(probeCount(app, `read:${statusError}`)).toBe(1);
    expect(app.count(`id:${statusError}`)).toBe(0);
    expect(app.count(`id:${unit}-clear`)).toBe(0);
    expect(app.count(`id:${unit}-loading`)).toBe(0);
    if (!app.clock) throw new Error("Missing test clock");
    await app.clock.runFor(30_000);
    await app.waitFor(`id:${statusError}`);
    expect(probeCount(app, `read:${statusError}`)).toBe(2);
    await app.clock.runFor(30_000);
    expect(probeCount(app, `read:${statusError}`)).toBe(3);
    expect(app.shows(`id:${statusError}`)).toBe(true);
  });

  for (const scene of [scenes.open, scenes.keyboard]) {
    test(`opens one translated confirmation without resetting (${scene})`, async () => {
      const app = await openNotice();
      expect(app.accessibility(`id:${base}-action`)).toMatchObject({ role: "button", name: "Відокремити цей комп’ютер" });
      await play(app, scene);
      expect(app.count(popup)).toBe(1);
      expect(app.accessibility("role:dialog")?.name).toBe("Відокремити цей комп’ютер?");
      expect(app.accessibility(`id:${base}-confirm-decline`)).toMatchObject({ role: "button", name: "Скасувати" });
      expect(app.accessibility(`id:${base}-confirm-action`)).toMatchObject({ role: "button", name: "Відокремити" });
      expect(app.accessibility("role:button[Закрити]")?.role).toBe("button");
      expect(app.texts().join("\n")).toContain("працюють як раніше.");
      expect(probeCount(app, `reset:${base}`)).toBe(0);
    });
  }

  for (const scene of [scenes.cancel, scenes.escape, scenes.keyboardCancel]) {
    test(`leaves the notice and skips reset when dismissed (${scene})`, async () => {
      const app = await openNotice();
      await play(app, scene);
      await app.waitFor(popup, { state: "gone" });
      expect(app.shows(`id:${base}`)).toBe(true);
      expect(probeCount(app, `reset:${base}`)).toBe(0);
      expect(app.count(feedback)).toBe(0);
    });
  }

  test("the close button dismisses the confirmation without resetting", async () => {
    const app = await openNotice();
    await play(app, scenes.open);
    await app.press("role:button[Закрити]");
    await app.waitFor(popup, { state: "gone" });
    expect(app.shows(`id:${base}`)).toBe(true);
    expect(probeCount(app, `reset:${base}`)).toBe(0);
  });

  test("confirms once and disables repeat presses while waiting for the reset", async () => {
    const app = await openNotice();
    await play(app, scenes.busy);
    const button = `id:${waiting}-action`;
    await app.waitUntil(() => app.enabled(button) === false);
    expect(app.accessibility(button)?.disabled).toBe(true);
    await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `reset:${waiting}`)).toBe(1);
    expect(app.count(feedback)).toBe(0);
  });

  test("resets once, removes the notice and shows success", async () => {
    const app = await openNotice();
    await play(app, scenes.success);
    expect(probeCount(app, `reset:${base}`)).toBe(1);
    expect(app.count(`id:${base}`)).toBe(0);
    expect(app.texts()).toContain("Тепер цей комп’ютер окремий. Додайте пристрої тут знову, щоб підключатися до нього будь-де.");
    expect(app.accessibility(`${feedback}-close`)).toMatchObject({ role: "button", name: "Закрити" });
  });

  test("reports a failed reset and re-enables the action", async () => {
    const app = await openNotice();
    await play(app, scenes.failure);
    expect(probeCount(app, `reset:${failing}`)).toBe(1);
    expect(app.shows(`id:${failing}`)).toBe(true);
    expect(app.enabled(`id:${failing}-action`)).toBe(true);
    expect(app.texts()).toContain("Не вдалося відокремити цей комп’ютер");
    expect(app.accessibility(`${feedback}-action`)).toMatchObject({ role: "button", name: "Copy" });
  });

  test("keeps the notice when the successful reset still reports a conflict", async () => {
    const app = await openNotice();
    await play(app, scenes.retained);
    const retained = `${unit}-before-retained`;
    expect(probeCount(app, `reset:${retained}`)).toBe(1);
    expect(app.count(`id:${retained}`)).toBe(1);
    expect(app.enabled(`id:${retained}-action`)).toBe(true);
    expect(app.texts()).toContain("Тепер цей комп’ютер окремий. Додайте пристрої тут знову, щоб підключатися до нього будь-де.");
  });
});
