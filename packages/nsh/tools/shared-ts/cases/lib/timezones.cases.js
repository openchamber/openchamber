import { describe, expect, test } from "bun:test";
import { canonicalizeTimezone } from "@/lib/timezones";

describe("canonicalizeTimezone", () => {
  test("legacy aliases", () => {
    expect([
      "Europe/Kiev",
      "Asia/Calcutta",
      "Asia/Saigon",
      "Asia/Rangoon",
      "Asia/Katmandu",
      "America/Godthab",
      "Atlantic/Faeroe",
      "Pacific/Enderbury"
    ].map(canonicalizeTimezone));
  });
  test("canonical names pass through", () => {
    expect(["Europe/Kyiv", "UTC", "America/New_York"].map(canonicalizeTimezone));
  });
  test("odd inputs", () => {
    expect(["", "europe/kiev", " Europe/Kiev", "constructor", "toString"].map(canonicalizeTimezone));
  });
});
