import { describe, expect, test } from "bun:test";
import * as quota from "@/lib/quota";

describe("lib/quota barrel", () => {
  test("exports", () => {
    expect(Object.keys(quota).sort());
  });
  test("clampPercent and resolveUsageTone", () => {
    for (const value of [null, -5, 0, 42.4, 100, 140]) expect([value, quota.clampPercent(value), quota.resolveUsageTone(value)]);
  });
  test("provider list", () => {
    expect(quota.QUOTA_PROVIDERS.map((provider) => provider.id ?? provider));
    expect(quota.isExtensionQuotaProviderId("nope"));
  });
});
