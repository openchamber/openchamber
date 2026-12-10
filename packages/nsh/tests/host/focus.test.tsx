import { expect, test } from "nsh/test";

import { clearFocusedIfHeldBy, focusedField, setFocused, type FocusedField } from "../../src/host/focus";

const field = (kind: FocusedField["kind"]): FocusedField => ({ kind, blur: () => clearFocusedIfHeldBy(fields[kind]) });
const fields = { input: field("input"), textarea: field("textarea") };

test("the focused field follows the last focus, and a late blur of the old field keeps the new one", () => {
  expect(focusedField()).toBe(null);
  setFocused(fields.input);
  setFocused(fields.textarea);
  clearFocusedIfHeldBy(fields.input);
  expect(focusedField()).toBe(fields.textarea);
  fields.textarea.blur();
  expect(focusedField()).toBe(null);
});
