import { describe, expect, test } from "bun:test";
import { PROVIDER_AUTH_FAILURE_MESSAGE, isLikelyProviderAuthFailure } from "@/lib/messages/providerAuthError";
const check = (values) => values.map((value) => [value, isLikelyProviderAuthFailure(value)]);

describe("isLikelyProviderAuthFailure", () => {
  test("message constant", () => {
    expect(PROVIDER_AUTH_FAILURE_MESSAGE);
  });
  test("non-strings", () => {
    expect(check([undefined, null, 401, {}, ["unauthorized"], true]));
  });
  test("empty and blank", () => {
    expect(check(["", "   ", `
	`]));
  });
  test("direct phrases", () => {
    expect(check(["Token refresh failed", "401 UNAUTHORIZED", "Invalid Token supplied", "expired token", "  Unauthorized  "]));
  });
  test("oauth with failure words", () => {
    expect(check(["OAuth failed", "oauth token invalid", "OAUTH session EXPIRED", "oauth ok", "failed without the word"]));
  });
  test("401 with auth context", () => {
    expect(check(["HTTP 401 auth required", "status 401: token missing", "error 401", "4011 auth", "x401 auth", "401auth", "(401) authentication"]));
  });
  test("unrelated errors", () => {
    expect(check(["rate limit exceeded", "500 internal server error", "network timeout", "author not found 400"]));
  });
  test("unicode", () => {
    expect(check(["Помилка 401 auth", "ÜNAUTHORIZED"]));
  });
});
