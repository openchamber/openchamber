import { expect, test } from "nsh/test";
import type { ViewRef } from "nsh";

import { createAnnotationFocus } from "../../../../../src/ported/components/views/pierreDiff/useDiffAnnotations";

test("retries focus after layout unless a user action has released it", () => {
  let ready = false;
  let active: ViewRef | null = null;
  let attempts = 0;
  const field: ViewRef = {
    focus() {
      attempts++;
      if (ready) active = field;
    },
    blur() { active = null; },
    clearSelection() {},
    selectAll() {},
    measure: async () => null,
    reveal() {},
    animateLayout() {},
  };
  const focus = createAnnotationFocus({
    activeField: () => active,
    hasFocusOutside: () => false,
    isAttached: (node) => node === field,
  });
  active = field;
  focus.holdTypingField();
  field.blur();
  focus.returnTypingField();
  expect(active).toBeNull();
  ready = true;
  focus.returnTypingField();
  expect(active).toBe(field);
  field.blur();
  focus.returnTypingField();
  expect(active).toBeNull();
  active = field;
  focus.holdTypingField();
  field.blur();
  focus.releaseTypingField(null);
  focus.returnTypingField();
  expect(active).toBeNull();
  expect(attempts).toBe(2);
});
