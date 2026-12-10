import { expect, test } from "bun:test";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";

test("permission shortcuts honor normalized overrides and explicit unassignment", () => {
  const action = "permission_allow_once";
  expect(getEffectiveShortcutCombo(action, { [action]: "Cmd + A" })).toBe("mod+a");
  expect(getEffectiveShortcutCombo(action, { [action]: "__unassigned__" })).toBe("");
  expect(getEffectiveShortcutCombo("unknown")).toBe("");
});
