import { describe, expect, test } from "bun:test";
import { useOptionalThemeSystem, useThemeSystem } from "@/contexts/useThemeSystem";

describe("useThemeSystem", () => {
  test("exports two hooks", () => {
    expect([useThemeSystem instanceof Function, useOptionalThemeSystem instanceof Function]);
  });
});
