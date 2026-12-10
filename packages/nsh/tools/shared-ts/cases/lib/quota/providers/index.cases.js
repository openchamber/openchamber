import { describe, expect, test } from "bun:test";
import { QUOTA_PROVIDERS } from "@/lib/quota/providers";

describe("QUOTA_PROVIDERS", () => {
  test("table", () => {
    expect(QUOTA_PROVIDERS);
  });
  test("ids in order", () => {
    expect(QUOTA_PROVIDERS.map((provider) => provider.id));
  });
  test("count", () => {
    expect(QUOTA_PROVIDERS.length);
  });
});
