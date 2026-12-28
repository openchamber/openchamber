import { useUIStore } from "@/stores/useUIStore";
import { describe, expect, test } from "nsh/test";

import { fieldAutoCorrect, followsSpellcheckSetting } from "../../src/ui/spelling";

describe("spelling marks", () => {
  test("a field follows the spellcheck setting while it is open, and a phone always checks", () => {
    const before = useUIStore.getState().inputSpellcheckEnabled;
    try {
      useUIStore.setState({ inputSpellcheckEnabled: false });
      const desktop = followsSpellcheckSetting(() => false, false);
      const phone = followsSpellcheckSetting(() => true, false);
      expect([desktop(), phone()]).toEqual([false, true]);
      useUIStore.getState().setInputSpellcheckEnabled(true);
      expect([desktop(), phone()]).toEqual([true, true]);
      useUIStore.getState().setInputSpellcheckEnabled(false);
      expect([desktop(), phone()]).toEqual([false, true]);
    } finally {
      useUIStore.setState({ inputSpellcheckEnabled: before });
    }
  });

  test("a comment field marks words without asking for corrections", () => {
    expect(fieldAutoCorrect(true, undefined, false)).toBe(true);
    expect(fieldAutoCorrect(undefined, "on", false)).toBe(false);
    expect(fieldAutoCorrect(true, "off", true)).toBe(false);
  });
});
