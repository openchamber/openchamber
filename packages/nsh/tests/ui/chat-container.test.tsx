import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { chatContainerStates } from "../../src/ui/chat-container.states";
import reactDark from "../../units/chat-container/react.dark.layout.json";
import reactLight from "../../units/chat-container/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const openState = (state: string) => {
  const frame = chatContainerStates.find(({ id }) => id === `chat-container-${state}`);
  if (!frame) throw new Error(`Unknown chat container state ${state}`);
  return openUnit("chat-container", { width: frame.width + 32, height: frame.height + 32 }, { state: frame.id });
};

describe("ChatContainer", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the empty chat has React's height and fill in ${scheme}`, async () => {
      const app = await openUnit("chat-container", { colorScheme: scheme, width: 792, height: 692 });
      const id = "chat-container-empty";
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
      if (!expected) throw new Error(`React fixture did not draw ${id}`);
      expect(app.count(`id:${id}`)).toBe(1);
      expectReactBox({ id: expected?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
        id: expected?.testID, height: expected.bounds.height, fill: expected.background,
      });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("chat-container");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("an unselected chat only requests a draft when configured", async () => {
    const empty = await openState("empty");
    expect(empty.texts()).toContain("Start a new chat");
    expect(probeCount(empty, "chat-container-empty:auto-open")).toBe(0);
    const automatic = await openState("auto-draft");
    await automatic.waitUntil(() => probeCount(automatic, "chat-container-auto-draft:auto-open") === 1);
    expect(automatic.texts()).not.toContain("Start a new chat");
    const failure = await openState("initial-error");
    expect(failure.texts()).toContain("Connection closed");
    expect(failure.count("id:chat-container-initial-error-surface")).toBe(0);
  });

  test("a failed transcript offers the appropriate keyboard-accessible recovery", async () => {
    const recovery = [
      { state: "load-error", action: "retry", name: "Try again" },
      { state: "auth-error", action: "login", name: "Log in" },
    ];
    for (const { state, action, name } of recovery) {
      const app = await openState(state);
      const id = `chat-container-${state}`;
      const control = `id:${id}-${action}`;
      expect(app.count(`id:${id}-error >> role:button[${name}]`)).toBe(1);
      expect(app.accessibility(control)?.disabled).toBe(false);
      await app.press(control);
      await app.waitUntil(() => probeCount(app, `${id}:${action}`) === 1);
      if (action === "retry") await app.waitFor(`id:${id}-hydration`);
    }
  });

  test("Escape closes the open timeline", async () => {
    const app = await openState("timeline");
    await app.waitFor("role:dialog");
    await app.keyboard.press("escape");
    await app.waitUntil(() => probeCount(app, "chat-container-timeline:timeline:false") === 1);
    expect(app.count("role:dialog")).toBe(0);
  });
});
