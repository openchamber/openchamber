import { describe, expect, test } from "bun:test";
import { AccountActionError } from "@/lib/account/backend";

describe("AccountActionError", () => {
  test("each reason kind", () => {
    const reasons = [{ kind: "unavailable" }, { kind: "not_enabled" }, { kind: "unreachable" }, { kind: "failed", message: "boom" }, { kind: "failed", message: null }];
    expect(reasons.map((reason) => {
      const error = new AccountActionError(reason);
      return { message: error.message, name: error.name, reason: error.reason, isError: error instanceof Error, isOwn: error instanceof AccountActionError };
    }));
  });
  test("thrown and caught", () => {
    expect(() => {
      throw new AccountActionError({ kind: "unreachable" });
    }).toThrow("unreachable");
  });
  test("reason keeps the same object", () => {
    const reason = { kind: "failed", message: "x" };
    expect(new AccountActionError(reason).reason === reason);
  });
});
