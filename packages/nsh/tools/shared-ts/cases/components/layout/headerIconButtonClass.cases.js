import { describe, expect, test } from "bun:test";
import { DESKTOP_HEADER_ICON_BUTTON_CLASS, DESKTOP_HEADER_QUIET_ICON_BUTTON_CLASS } from "@/components/layout/headerIconButtonClass";

describe("header icon button classes", () => {
  test("default class", () => {
    expect(DESKTOP_HEADER_ICON_BUTTON_CLASS);
  });
  test("quiet class", () => {
    expect(DESKTOP_HEADER_QUIET_ICON_BUTTON_CLASS);
  });
});
