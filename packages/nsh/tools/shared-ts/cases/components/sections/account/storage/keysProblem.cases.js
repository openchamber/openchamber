import { describe, expect, test } from "bun:test";
import { problemText } from "@/components/sections/account/storage/keysProblem";
const t = (key) => `t:${key}`;

describe("problemText", () => {
  for (const state of ["keys-unreadable", "revoked", "fork-detected", "incarnation-changed", "unsupported-format", "ok", "", undefined, null]) {
    test(`state ${String(state)}`, () => {
      expect(problemText(t, state));
    });
  }
});
