import { describe, expect, test } from "bun:test";
import {
  chromaticDistance,
  colorAlpha,
  colorHue,
  contrastRatio,
  mixColor,
  onColor,
  opaqueColor,
  readableText,
  tintColor,
  toHexColor,
  withOpacity
} from "@/lib/theme/color";
const parseable = ["#fff", "#FFFF", "#123456", "#12345680", "  #abc  ", "rgb(10, 20, 30)", "rgba(10 20 30 / 0.5)", "RGBA(0,0,0,1)", "rgb(1.5, 2.5, 3.5)"];
const unparseable = ["", "red", "#12", "#12345", "#ggg", "rgb(300, 0, 0)", "rgba(0, 0, 0, 2)", "hsl(0 0% 0%)", "var(--x)", "rgb(1, 2)"];

describe("toHexColor", () => {
  test("parseable", () => {
    expect(parseable.map(toHexColor));
  });
  test("unparseable", () => {
    expect(unparseable.map(toHexColor));
  });
  test("zero alpha", () => {
    expect([toHexColor("#00000000"), toHexColor("rgba(255,255,255,0)")]);
  });
});

describe("contrastRatio", () => {
  test("black on white and back", () => {
    expect([contrastRatio("#000", "#fff"), contrastRatio("#fff", "#000"), contrastRatio("#777", "#777")]);
  });
  test("translucent layers on canvases", () => {
    expect([
      contrastRatio("#ffffff80", "#000000"),
      contrastRatio("#000", "#ffffff00", "#000000"),
      contrastRatio("#58a6ff", "#0a0e14", "#0a0e14")
    ]);
  });
  test("unparseable", () => {
    expect([contrastRatio("red", "#fff"), contrastRatio("#000", "x"), contrastRatio("#000", "#fff", "nope")]);
  });
});

describe("readableText", () => {
  test("already readable", () => {
    expect([readableText("#000000", "#ffffff"), readableText("#ffffff", "#000000")]);
  });
  test("adjusted toward black or white", () => {
    expect([
      readableText("#aaaaaa", "#ffffff"),
      readableText("#333333", "#000000"),
      readableText("#ffcc00", "#ffffff"),
      readableText("#3366ff", "#0a0e14", "#0a0e14"),
      readableText("#808080", "#808080")
    ]);
  });
  test("translucent background", () => {
    expect(readableText("#888888", "#00000080", "#ffffff"));
  });
  test("unparseable returns foreground", () => {
    expect([readableText("var(--x)", "#fff"), readableText("#777", "nope"), readableText("#777", "#fff", "nope")]);
  });
});

describe("onColor", () => {
  test("backgrounds", () => {
    expect(["#ffffff", "#000000", "#ffcc00", "#0055ff", "#808080", "#00000000"].map((background) => onColor(background, "#ffffff")));
  });
  test("dark canvas and unparseable", () => {
    expect([onColor("#00000000", "#000000"), onColor("bad", "#ffffff"), onColor("#fff", "bad")]);
  });
});

describe("colorAlpha", () => {
  test("parseable colors", () => {
    expect(parseable.map(colorAlpha));
  });
  test("keywords", () => {
    expect(["transparent", "TRANSPARENT", "red", "currentColor", "inherit", "initial", "unset"].map(colorAlpha));
  });
  test("css color functions", () => {
    expect([
      "hsl(0 0% 0% / 50%)",
      "hsla(0, 0%, 0%, 0.25)",
      "oklch(0.5 0.1 200 / .3)",
      "lab(50 20 30)",
      "hwb(0 0% 0%)",
      "color(display-p3 1 0 0 / 1.5)",
      "rgb(from red r g b / 0.5)",
      "oklch(none 0.1 200)",
      "hsl(0 0% 0% / 1 / 2)",
      "lch(1, 2)",
      "oklab(0.5, 0.1, 0.1, 0.5)",
      "hsl(0 0% 0% / -10%)",
      "hsl(0 0% 0% / abc)",
      "var(--x)",
      ""
    ].map(colorAlpha));
  });
});

describe("opaqueColor", () => {
  test("values", () => {
    expect([
      "#12345680",
      "#fff",
      "rgba(1, 2, 3, 0.5)",
      "red",
      "Transparent",
      "transparent",
      "var(--x)",
      "rgb(from var(--x) r g b / 1)",
      "hsl(0 0% 0% / 0.5)",
      ""
    ].map(opaqueColor));
  });
});

describe("withOpacity", () => {
  test("parseable", () => {
    expect([withOpacity("#123456", 0.5), withOpacity("#fff", 0), withOpacity("#fff", 1), withOpacity("rgba(1,2,3,0.4)", 0.31)]);
  });
  test("unparseable", () => {
    expect([withOpacity("var(--x)", 0.5), withOpacity("red", 0.125)]);
  });
});

describe("mixColor", () => {
  test("parseable", () => {
    expect([
      mixColor("#000000", "#ffffff", 0.5),
      mixColor("#ff0000", "#0000ff", 0),
      mixColor("#ff0000", "#0000ff", 1),
      mixColor("#ff000080", "#00000080", 0.5, "#ffffff")
    ]);
  });
  test("unparseable", () => {
    expect([mixColor("var(--a)", "#fff", 0.25), mixColor("#000", "#fff", 0.5, "bad")]);
  });
});

describe("tintColor", () => {
  test("parseable", () => {
    expect([
      tintColor("#ff0000", "#ffffff", 0.1),
      tintColor("#58a6ff", "#0a0e14", 0.16, "#0a0e14"),
      tintColor("#00ff00", "#808080", 0),
      tintColor("#00ff00", "#808080", 1)
    ]);
  });
  test("unparseable returns surface", () => {
    expect([tintColor("bad", "#fff", 0.5), tintColor("#f00", "bad", 0.5)]);
  });
});

describe("chromaticDistance", () => {
  test("values", () => {
    expect([
      chromaticDistance("#ff0000", "#ff0000", "#ffffff", "#ffffff"),
      chromaticDistance("#ff0000", "#00ff00", "#ffffff", "#ffffff"),
      chromaticDistance("#ff000080", "#0000ff80", "#000000", "#000000"),
      chromaticDistance("bad", "#000", "#fff", "#fff")
    ]);
  });
});

describe("colorHue", () => {
  test("values", () => {
    expect([
      colorHue("#ff0000", "#ffffff"),
      colorHue("#00ff00", "#ffffff"),
      colorHue("#0000ff", "#ffffff"),
      colorHue("#ffcc00", "#000000"),
      colorHue("#808080", "#ffffff"),
      colorHue("#ff000000", "#ffffff"),
      colorHue("bad", "#fff")
    ]);
  });
});
