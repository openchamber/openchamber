import { describe, expect, test } from "bun:test";
import { parseDay } from "@/components/views/usage/usageStatsFormat";
const time = (key) => parseDay(key).getTime();

describe("parseDay", () => {
  test("ordinary day", () => {
    expect(time("2026-03-15"));
  });
  test("first day of year and epoch", () => {
    expect([time("2026-01-01"), time("1970-01-01")]);
  });
  test("leap day", () => {
    expect([time("2024-02-29"), time("2023-02-29")]);
  });
  test("month and day overflow roll over", () => {
    expect([time("2026-13-01"), time("2026-01-32"), time("2026-00-00")]);
  });
  test("ISO string", () => {
    expect(parseDay("2026-12-31").toISOString());
  });
  test("UTC fields", () => {
    const date = parseDay("2025-07-04");
    expect([date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours()]);
  });
  test("invalid input", () => {
    expect([time(""), time("2026"), time("2026-05"), time("abc-de-fg")]);
  });
  test("two-digit year", () => {
    expect(time("99-01-01"));
  });
});
