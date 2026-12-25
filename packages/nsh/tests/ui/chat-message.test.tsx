import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { answerText, promptText } from "../../src/ui/chat-message.states";
import reactDark from "../../units/chat-message/react.dark.layout.json";
import reactLight from "../../units/chat-message/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "chat-message";
const open = (state: string) => openUnit(unit, {}, { state });

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`user bubble matches React's measured bounds and fill, ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    const node = reference.nodes.find((entry: { testID: string | null }) => entry.testID === "chat-message-bubble");
    expect(node).toBeDefined();
    const actual = app.layout("id:chat-message-bubble");
    expect(actual).not.toBeNull();
    expectReactBox({ id: node?.testID, height: actual?.height }, { id: node?.testID, height: node?.bounds.height });
    expect(app.spanStyle(`text:${promptText}`)).toMatchObject({ fontSize: node?.font.size, fontWeight: node?.font.weight, lineHeight: node?.font.lineHeight });
    const text = app.layout(`text:${promptText}`);
    expect((actual?.width ?? 0) - (text?.width ?? 0)).toBe((node?.bounds.width ?? 0) - (node?.textBounds?.width ?? 0));
    expectReactBox({ id: "chat-message-bubble", fill: app.viewStyle("id:chat-message-bubble")?.backgroundColor ?? null }, {
      id: "chat-message-bubble", fill: node?.background,
    });
  });
}

test("empty prompts are hidden but the prompt's source keeps a bubble visible", async () => {
  const empty = await open("empty-user");
  expect(empty.count("id:chat-message")).toBe(0);
  const origin = await open("prompt-origin");
  expect(origin.count("id:chat-message-bubble")).toBe(1);
  expect(origin.texts().some((text) => text.includes("Release notes draft"))).toBe(true);
});

test("waiting steer has a status and cannot revert; cold cached messages cannot revert either", async () => {
  const waiting = await open("waiting");
  const status = waiting.accessibility("id:chat-message-waiting");
  expect(status?.label).toBe("Waiting for the agent");
  expect(waiting.count("label:Revert to this message")).toBe(0);
  const cached = await open("cached");
  expect(cached.count("label:Revert to this message")).toBe(0);
  expect(cached.texts()).toContain(promptText);
});

test("assistant errors show only on the last answer", async () => {
  const last = await open("assistant-error");
  expect(last.texts().some((text) => text.includes("Provider is temporarily unavailable"))).toBe(true);
  const superseded = await open("superseded-error");
  expect(superseded.texts().some((text) => text.includes("Provider is temporarily unavailable"))).toBe(false);
  expect(superseded.texts()).toContain(answerText);
});

test("copy uses the displayed prompt and user animation reports the message it consumed", async () => {
  const app = await open("animated");
  expect(probeCount(app, "animated:prompt")).toBe(1);
  const copy = "label:Copy message text";
  expect(app.accessibility(copy)?.role).toBe("button");
  await app.press(copy);
  expect(probeCount(app, `copy:${promptText}`)).toBe(1);
});

test("a file preview opens above its message and Escape returns to the same bubble", async () => {
  const app = await open("image-preview");
  await app.press("role:button[preview.png]");
  expect(app.count("label:Close image preview")).toBe(1);
  await app.keyboard.press("escape");
  expect(app.count("label:Close image preview")).toBe(0);
  expect(app.count("id:chat-message-bubble")).toBe(1);
});
