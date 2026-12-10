import { describe, expect, test } from "bun:test";
import {
  SEMANTIC_TYPOGRAPHY,
  VSCODE_TYPOGRAPHY,
  getScaledTypographyStyle,
  getTypographyVariable,
  toolDisplayStyles,
  typography
} from "@/lib/typography";

describe("constants", () => {
  test("SEMANTIC_TYPOGRAPHY", () => {
    expect(SEMANTIC_TYPOGRAPHY);
  });
  test("VSCODE_TYPOGRAPHY", () => {
    expect(VSCODE_TYPOGRAPHY);
  });
  test("typography", () => {
    expect(typography);
  });
  test("toolDisplayStyles data", () => {
    expect({ padding: toolDisplayStyles.padding, backgroundOpacity: toolDisplayStyles.backgroundOpacity });
  });
});

describe("getTypographyVariable", () => {
  test("every key", () => {
    expect(Object.keys(SEMANTIC_TYPOGRAPHY).map((key) => getTypographyVariable(key)));
  });
  test("single word", () => {
    expect(getTypographyVariable("markdown"));
  });
  test("multiple capitals", () => {
    expect(getTypographyVariable("settingsPageTitle"));
  });
});

describe("getScaledTypographyStyle", () => {
  test("100 percent", () => {
    expect(getScaledTypographyStyle(100));
  });
  test("110 percent", () => {
    expect(getScaledTypographyStyle(110));
  });
  test("90 percent", () => {
    expect(getScaledTypographyStyle(90));
  });
  test("0 percent", () => {
    expect(getScaledTypographyStyle(0));
  });
  test("negative percent", () => {
    expect(getScaledTypographyStyle(-50));
  });
  test("fractional percent", () => {
    expect(getScaledTypographyStyle(87.5));
  });
  test("repeating decimal scale", () => {
    expect(getScaledTypographyStyle(33));
  });
  test("vscode base", () => {
    expect(getScaledTypographyStyle(120, VSCODE_TYPOGRAPHY));
  });
  test("vscode base at 100", () => {
    expect(getScaledTypographyStyle(100, VSCODE_TYPOGRAPHY));
  });
});

describe("toolDisplayStyles getters", () => {
  test("getCollapsedStyles", () => {
    expect(toolDisplayStyles.getCollapsedStyles());
  });
  test("getPopupStyles", () => {
    expect(toolDisplayStyles.getPopupStyles());
  });
  test("getPopupContainerStyles", () => {
    expect(toolDisplayStyles.getPopupContainerStyles());
  });
  test("getInlineStyles", () => {
    expect(toolDisplayStyles.getInlineStyles());
  });
});
