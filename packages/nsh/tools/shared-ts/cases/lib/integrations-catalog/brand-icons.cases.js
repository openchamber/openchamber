import { describe, expect, test } from "bun:test";
import { brandIconFor } from "@/lib/integrations-catalog/brand-icons";

describe("brandIconFor", () => {
  test("known brands", () => {
    for (const id of ["linear", "atlassian", "notion", "gitlab", "shortcut", "upstash", "ifttt", "new-relic", "better-stack"]) {
      expect([id, brandIconFor(id)]);
    }
  });
  test("unknown", () => {
    expect(brandIconFor("nope"));
  });
  test("empty and case mismatch", () => {
    expect(brandIconFor(""));
    expect(brandIconFor("Linear"));
    expect(brandIconFor(" linear"));
  });
  test("object prototype keys", () => {
    expect(brandIconFor("toString"));
    expect(brandIconFor("__proto__"));
  });
});
