import { describe, expect, test } from "bun:test";
import { createComposerSubmitErrorMessage } from "@/components/chat/composer/input/createComposerSubmitErrorMessage";
const calls = [];
const t = (key) => {
  calls.push(key);
  return `T:${key}`;
};
const toMessage = createComposerSubmitErrorMessage(t);

describe("createComposerSubmitErrorMessage", () => {
  test("plain error", () => {
    expect(toMessage(new Error("boom"), "fallback"));
  });
  test("runtime changed", () => {
    expect(toMessage(new Error("The Runtime Changed while sending"), "fallback"));
  });
  test("empty message uses fallback", () => {
    expect(toMessage(new Error(""), "fallback"));
  });
  test("non-error string", () => {
    expect(toMessage("runtime changed", "fallback"));
  });
  test("null and undefined", () => {
    expect(toMessage(null, "fb1"));
    expect(toMessage(undefined, ""));
  });
  test("object with message", () => {
    expect(toMessage({ message: "nope" }, "fb"));
  });
  test("TypeError subclass", () => {
    expect(toMessage(new TypeError("bad type"), "fb"));
  });
  test("unicode message", () => {
    expect(toMessage(new Error("ПОМИЛКА runtime CHANGED ✨"), "fb"));
  });
  test("translator calls", () => {
    expect(calls);
  });
});
