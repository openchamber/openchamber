import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { sideChatSessionLineStates } from "../../src/ui/side-chat-session-line.states";
import reactDark from "../../units/side-chat-session-line/react.dark.layout.json";
import reactLight from "../../units/side-chat-session-line/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const ids = sideChatSessionLineStates.flatMap(({ id }) => [id, `${id}-project`, `${id}-tail`]);

describe("SideChatSessionLine", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("side-chat-session-line", { colorScheme: scheme });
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
    const app = await openUnit("side-chat-session-line");
    expectReactTexts(app, reactLight.nodes);
  });

  test("one gap parts the project from the agent and model, which stay inside a narrow line", async () => {
    const app = await openUnit("side-chat-session-line");
    const react = (id: string) => reactLight.nodes.find((node: { testID: string | null }) => node.testID === id)!.bounds;
    for (const id of ["side-chat-session-line-agent-model", "side-chat-session-line-model-only", "side-chat-session-line-narrow"]) {
      const measure = (box: (part: string) => { x: number; width: number }) => {
        const [line, project, tail] = [box(id), box(`${id}-project`), box(`${id}-tail`)];
        return { gap: Math.round(tail.x - project.x - project.width), end: Math.round(line.x + line.width - tail.x - tail.width) };
      };
      expect({ id, ...measure((part) => app.layout(`id:${part}`)!) }).toEqual({ id, ...measure(react) });
    }
  });

  test("the line names the project, then the agent and model after a separator", async () => {
    const app = await openUnit("side-chat-session-line");
    const texts = app.texts();
    expect(texts).toContain("/work/openchamber");
    expect(texts.some((text) => text.startsWith("· build · "))).toBe(true);
    expect(app.count("id:side-chat-session-line-project-only-tail")).toBe(0);
    expect(app.count("id:side-chat-session-line-project-only-project")).toBe(1);
  });

  test("a model with levels shows its effort after it, lowercased; a model without levels shows none", async () => {
    const app = await openUnit("side-chat-session-line");
    const texts = app.texts();
    expect(texts.some((text) => text.includes("Claude Sonnet 4.5") && text.endsWith(" / high"))).toBe(true);
    expect(texts.some((text) => text.includes("Claude Sonnet 4.5") && text.endsWith(" / default"))).toBe(true);
    expect(texts.some((text) => text.includes("Claude Haiku 4.5") && text.includes(" / "))).toBe(false);
  });
});
