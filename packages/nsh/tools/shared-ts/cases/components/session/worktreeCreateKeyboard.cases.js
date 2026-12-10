import { describe, expect, test } from "bun:test";
import { handleWorktreeCreateKeyDown } from "@/components/session/worktreeCreateKeyboard";
const run = (init) => {
  const calls = [];
  const event = {
    key: init.key,
    repeat: init.repeat ?? false,
    isComposing: init.isComposing ?? false,
    keyCode: init.keyCode ?? 13
  };
  if (init.nativeEvent)
    event.nativeEvent = init.nativeEvent;
  event.preventDefault = () => calls.push("preventDefault");
  event.stopPropagation = () => calls.push("stopPropagation");
  handleWorktreeCreateKeyDown(event, () => calls.push("submit"));
  return calls;
};

describe("handleWorktreeCreateKeyDown", () => {
  test("Enter submits", () => {
    expect(run({ key: "Enter" }));
  });
  test("repeated Enter does not submit", () => {
    expect(run({ key: "Enter", repeat: true }));
  });
  test("other key is ignored", () => {
    expect(run({ key: "a", keyCode: 65 }));
  });
  test("Escape is ignored", () => {
    expect(run({ key: "Escape", keyCode: 27 }));
  });
  test("Enter while composing is ignored", () => {
    expect(run({ key: "Enter", isComposing: true }));
  });
  test("Enter with IME keyCode 229 is ignored", () => {
    expect(run({ key: "Enter", keyCode: 229 }));
  });
  test("React event composing via nativeEvent", () => {
    expect(run({ key: "Enter", nativeEvent: { isComposing: true, keyCode: 13 } }));
  });
  test("React event not composing via nativeEvent", () => {
    expect(run({ key: "Enter", nativeEvent: { isComposing: false, keyCode: 13 } }));
  });
  test("lowercase enter key name", () => {
    expect(run({ key: "enter" }));
  });
});
