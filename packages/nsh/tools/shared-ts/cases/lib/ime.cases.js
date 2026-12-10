import { describe, expect, test } from "bun:test";
import { isIMECompositionEvent } from "@/lib/ime";
const native = (isComposing, keyCode) => ({ isComposing, keyCode });
const synthetic = (isComposing, keyCode) => ({ nativeEvent: { isComposing, keyCode }, isComposing: !isComposing, keyCode: 0 });

describe("isIMECompositionEvent", () => {
  test("native composing", () => {
    expect(isIMECompositionEvent(native(true, 13)));
  });
  test("native keyCode 229", () => {
    expect(isIMECompositionEvent(native(false, 229)));
  });
  test("native plain key", () => {
    expect(isIMECompositionEvent(native(false, 13)));
    expect(isIMECompositionEvent(native(false, 0)));
  });
  test("synthetic event reads nativeEvent", () => {
    expect(isIMECompositionEvent(synthetic(true, 13)));
    expect(isIMECompositionEvent(synthetic(false, 229)));
    expect(isIMECompositionEvent(synthetic(false, 65)));
  });
  test("missing fields", () => {
    expect(isIMECompositionEvent({}));
  });
});
