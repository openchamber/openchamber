import { describe, expect, test } from "bun:test";
import { convertThemeToXterm, toGhosttyTheme } from "@/lib/terminalTheme";
const darkColors = {
  primary: { base: "#58a6ff", hover: "#65adff", active: "#73b4ff", foreground: "#0a0e14", muted: "#58a6ff80" },
  surface: {
    background: "#0a0e14",
    foreground: "#e5e6e8",
    muted: "#05070c",
    mutedForeground: "#7d848e",
    elevated: "#13171e",
    elevatedForeground: "#e5e6e8",
    overlay: "#000000aa",
    subtle: "#10141a"
  },
  interactive: {
    border: "#ffffff0d",
    borderHover: "#ffffff33",
    borderFocus: "#a3cdfe",
    selection: "#373d44d8",
    selectionForeground: "#e5e6e8",
    focus: "#a3cdfe",
    focusRing: "#a3cdfe",
    cursor: "#ccd4dc",
    hover: "#ffffff0f",
    active: "#ffffff15"
  },
  status: {
    error: "#f85149",
    errorForeground: "#ffffff",
    errorBackground: "#f8514929",
    errorBorder: "#f8514973",
    warning: "#e3b341",
    warningForeground: "#000000",
    warningBackground: "#e3b34129",
    warningBorder: "#e3b34173",
    success: "#3fb950",
    successForeground: "#000000",
    successBackground: "#3fb95029",
    successBorder: "#3fb95073",
    info: "#83afe0",
    infoForeground: "#000000",
    infoBackground: "#83afe029",
    infoBorder: "#83afe073"
  },
  syntax: {
    base: {
      background: "#070b11",
      foreground: "#e6edf3",
      comment: "#8b949e",
      keyword: "#ff7b72",
      string: "#39c5cf",
      number: "#58a6ff",
      function: "#bc8cff",
      variable: "#d29922",
      type: "#f0883e",
      operator: "#79c0ff"
    }
  }
};
const lightColors = {
  primary: { base: "#0969da", hover: "#0860ca", active: "#0757ba" },
  surface: {
    background: "#ffffff",
    foreground: "#1f2328",
    muted: "#f6f8fa",
    mutedForeground: "#656d76",
    elevated: "#ffffff",
    elevatedForeground: "#1f2328",
    overlay: "#00000066",
    subtle: "#f3f4f6"
  },
  interactive: {
    border: "#d0d7de",
    borderHover: "#afb8c1",
    borderFocus: "#0969da",
    selection: "#0969da33",
    selectionForeground: "#1f2328",
    focus: "#0969da",
    focusRing: "#0969da",
    cursor: "#1f2328",
    hover: "#0000000a",
    active: "#00000014"
  },
  status: {
    error: "#cf222e",
    errorForeground: "#ffffff",
    errorBackground: "rgba(207, 34, 46, 0.1)",
    errorBorder: "#cf222e55",
    warning: "#9a6700",
    warningForeground: "#ffffff",
    warningBackground: "#9a670019",
    warningBorder: "#9a670055",
    success: "#1a7f37",
    successForeground: "#ffffff",
    successBackground: "#1a7f3719",
    successBorder: "#1a7f3755",
    info: "#0969da",
    infoForeground: "#ffffff",
    infoBackground: "#0969da19",
    infoBorder: "#0969da55"
  },
  syntax: {
    base: {
      background: "#f6f8fa",
      foreground: "#1f2328",
      comment: "#6e7781",
      keyword: "#cf222e",
      string: "#0a3069",
      number: "#0550ae",
      function: "#8250df",
      variable: "#953800",
      type: "#953800",
      operator: "#0550ae"
    }
  }
};
const makeTheme = (variant, colors = {}) => {
  const source = variant === "dark" ? darkColors : lightColors;
  return JSON.parse(JSON.stringify({
    metadata: { id: `fixture-${variant}`, name: `Fixture ${variant}`, description: "fixture", version: "1.0.0", variant, tags: [variant] },
    colors: { ...source, ...colors }
  }));
};

describe("convertThemeToXterm", () => {
  test("dark", () => {
    expect(convertThemeToXterm(makeTheme("dark")));
  });
  test("light with explicit background", () => {
    expect(convertThemeToXterm(makeTheme("light"), "#fafafa"));
  });
  test("unparseable selection", () => {
    const theme = makeTheme("dark");
    theme.colors.interactive.selection = "var(--sel)";
    expect(convertThemeToXterm(theme).selectionInactiveBackground);
  });
});

describe("toGhosttyTheme", () => {
  test("from converted themes", () => {
    expect([toGhosttyTheme(convertThemeToXterm(makeTheme("dark"))), toGhosttyTheme(convertThemeToXterm(makeTheme("light")))]);
  });
  test("color formats and fallbacks", () => {
    const xterm = convertThemeToXterm(makeTheme("dark"));
    expect(toGhosttyTheme({
      ...xterm,
      background: "rgba(10, 20, 30, 0.5)",
      foreground: "#abc",
      cursor: "nope",
      black: "#1234",
      red: "#11223344",
      green: "rgb(1 2 3)",
      yellow: "rgb(256, 0, 0)",
      blue: "  #ABCDEF  ",
      magenta: "rgb(1, 2, 3 / 0.5)",
      cyan: "hsl(0 0% 0%)",
      white: ""
    }));
  });
  test("unparseable background and foreground", () => {
    const xterm = convertThemeToXterm(makeTheme("light"));
    expect(toGhosttyTheme({ ...xterm, background: "transparent", foreground: "var(--fg)", cursor: "#000" }));
  });
});
