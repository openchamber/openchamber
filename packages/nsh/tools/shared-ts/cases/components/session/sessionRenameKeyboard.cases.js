import { describe, expect, test } from "bun:test";
import { handleSessionRenameKeyDown } from "@/components/session/sessionRenameKeyboard";
const keyEvent = (log, init) => ({
  key: init.key,
  repeat: init.repeat ?? false,
  nativeEvent: { isComposing: init.isComposing ?? false, keyCode: init.keyCode ?? 0 },
  stopPropagation: () => log.push("stopPropagation"),
  preventDefault: () => log.push("preventDefault"),
  currentTarget: { form: init.form === false ? null : { requestSubmit: () => log.push("requestSubmit") } }
});
const run = (init) => {
  const log = [];
  handleSessionRenameKeyDown(keyEvent(log, init), () => log.push("cancel"));
  return log;
};

describe("handleSessionRenameKeyDown", () => {
  test("enter submits", () => {
    expect(run({ key: "Enter" }));
  });
  test("repeated enter does not submit", () => {
    expect(run({ key: "Enter", repeat: true }));
  });
  test("enter without form", () => {
    expect(run({ key: "Enter", form: false }));
  });
  test("escape cancels", () => {
    expect(run({ key: "Escape" }));
  });
  test("other key", () => {
    expect(run({ key: "a" }));
  });
  test("enter while composing", () => {
    expect(run({ key: "Enter", isComposing: true }));
  });
  test("escape with keyCode 229", () => {
    expect(run({ key: "Escape", keyCode: 229 }));
  });
});
