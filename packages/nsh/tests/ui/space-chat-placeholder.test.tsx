import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { spaceChatPlaceholderStates } from "../../src/ui/space-chat-placeholder.states";
import reactDark from "../../units/space-chat-placeholder/react.dark.layout.json";
import reactLight from "../../units/space-chat-placeholder/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...spaceChatPlaceholderStates];
const placeholder = (key: string) => `space-chat-placeholder-${key}`;

describe("SpaceChatPlaceholder", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("space-chat-placeholder", { colorScheme: scheme });
      let compared = 0;
      for (const id of states.flatMap((state) => [state.id, ...["icon", "title", "description", "start", "status"].map((part) => `${state.id}-${part}`)])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBeGreaterThan(states.length * 2);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("space-chat-placeholder");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a stopped space offers Start, which starts it once", async () => {
    const app = await openUnit("space-chat-placeholder");
    expect(app.texts()).toContain("This isolated space is stopped");
    expect(app.texts()).toContain("Its files are kept. Start it to open this chat.");
    expect(app.accessibility(`id:${placeholder("stopped")}-start`)).toMatchObject({ role: "button", name: "Start" });
    await app.press(`id:${placeholder("stopped")}-start`);
    expect(probeCount(app, "a1b2c3d4e5f6:start")).toBe(1);
  });

  test("without Start the space's status lines show instead", async () => {
    const app = await openUnit("space-chat-placeholder");
    for (const key of ["starting", "gatekeeper-gone", "unreachable", "missing", "running", "failed", "start-failed"]) {
      expect({ key, start: app.shows(`id:${placeholder(key)}-start`), status: app.shows(`id:${placeholder(key)}-status`) }).toEqual({ key, start: false, status: true });
    }
    expect(app.shows(`id:${placeholder("preparing")}-title`)).toBe(true);
    expect(app.count(`id:${placeholder("preparing")}-start`) + app.count(`id:${placeholder("preparing")}-status`)).toBe(0);
    expect(app.texts()).toContain("This chat’s isolated space can’t answer now");
    expect(app.texts()).toContain("Starting…");
  });

  test("a space the store does not know draws nothing", async () => {
    const app = await openUnit("space-chat-placeholder");
    expect(app.shows(`id:${placeholder("unknown")}`)).toBe(false);
  });

  test("a stopped space titles itself stopped only while it is exited, whatever its action", async () => {
    const app = await openUnit("space-chat-placeholder");
    for (const key of ["stopped", "starting", "gatekeeper-gone", "start-failed"]) {
      expect(app.accessibility(`id:${placeholder(key)}-title`)?.name).toBe("This isolated space is stopped");
    }
    for (const key of ["running", "preparing", "failed", "unreachable", "missing"]) {
      expect(app.accessibility(`id:${placeholder(key)}-title`)?.name).toBe("This chat’s isolated space can’t answer now");
    }
  });

  test("Start is reachable from the keyboard", async () => {
    const app = await openUnit("space-chat-placeholder");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, "a1b2c3d4e5f6:start")).toBe(1);
  });
});
