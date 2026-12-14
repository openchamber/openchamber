import { describe, expect, test } from "nsh/test";

import { getDefaultTheme, themes } from "@/lib/theme/themes";

import { themeOrDefault } from "../../../../../../src/ported/components/views/files/view/useFileThemes";

describe("useFileThemes", () => {
  test("the chosen light and dark themes are found by id among the available ones", () => {
    const light = themes.find((theme) => theme.metadata.variant === "light");
    const dark = themes.find((theme) => theme.metadata.variant === "dark");
    expect(light && themeOrDefault(themes, light.metadata.id, false)).toBe(light);
    expect(dark && themeOrDefault(themes, dark.metadata.id, true)).toBe(dark);
  });

  test("an id no available theme has falls back to the default theme of that variant", () => {
    expect(themeOrDefault(themes, "missing-theme", false)).toBe(getDefaultTheme(false));
    expect(themeOrDefault([], "missing-theme", true)).toBe(getDefaultTheme(true));
  });
});
