import { describe, expect, test } from "nsh/test";

import { getDefaultTheme } from "@/lib/theme/themes";

import { restingColor } from "../../src/state/agent-color";

describe("agent color", () => {
  test("an agent's resting color is a plain color between its theme color and the muted text", () => {
    for (const dark of [false, true]) {
      const theme = getDefaultTheme(dark);
      const resting = restingColor("var(--status-success)", theme);
      expect(resting).toMatch(/^#[0-9a-f]{6}/i);
      expect(resting).not.toBe(theme.colors.status.success);
      expect(resting).not.toBe(theme.colors.surface.mutedForeground);
    }
  });
});
