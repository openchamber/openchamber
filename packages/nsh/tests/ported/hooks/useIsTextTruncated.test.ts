import { expect, test } from "nsh/test";

import { useIsTextTruncated } from "../../../src/ported/hooks/useIsTextTruncated";

test("reads the replacement label after a keyed remount", () => {
  const ref = { current: () => ({ fullWidth: 80, availableWidth: 80 }) };
  expect(useIsTextTruncated(ref, ["Opus 5.5"])).toBe(false);

  ref.current = () => ({ fullWidth: 110, availableWidth: 80 });
  expect(useIsTextTruncated(ref, ["GPT-6.1 Sol"])).toBe(true);

  ref.current = () => ({ fullWidth: 110, availableWidth: 109 });
  expect(useIsTextTruncated(ref, ["GPT-6.1 Sol"])).toBe(false);
});
