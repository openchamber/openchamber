import { describe, expect, test } from "bun:test";
import { ROUTE_PARAMS, VALID_SETTINGS_SECTIONS, VALID_TABS } from "@/lib/router/types";

describe("router constants", () => {
  test("VALID_TABS", () => {
    expect(VALID_TABS);
  });
  test("VALID_SETTINGS_SECTIONS", () => {
    expect(VALID_SETTINGS_SECTIONS);
  });
  test("ROUTE_PARAMS", () => {
    expect(ROUTE_PARAMS);
  });
});
