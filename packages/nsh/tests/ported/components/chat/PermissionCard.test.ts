import { describe, expect, test } from "nsh/test";

import { permissionShortcutReply } from "../../../../src/ported/components/chat/usePermissionResponse";

describe("permission shortcuts", () => {
  test("requires a save pattern for the persistent response", () => {
    expect(permissionShortcutReply("alt+shift+enter", false)).toBeNull();
    expect(permissionShortcutReply("alt+enter", false)).toBe("once");
    expect(permissionShortcutReply("alt+backspace", false)).toBe("reject");
    expect(permissionShortcutReply("alt+shift+enter", true)).toBe("always");
    expect(permissionShortcutReply("alt+enter", true)).toBe("once");
    expect(permissionShortcutReply("enter", true)).toBeNull();
    expect(permissionShortcutReply("mod+alt+enter", true)).toBeNull();
  });

  test("uses the new key and frees defaults disabled by overrides", () => {
    const bindings = { permission_allow_once: "alt+y", permission_deny: "" };
    expect(permissionShortcutReply("alt+y", false, bindings)).toBe("once");
    expect(permissionShortcutReply("alt+enter", false, bindings)).toBeNull();
    expect(permissionShortcutReply("alt+backspace", false, bindings)).toBeNull();
  });
});
