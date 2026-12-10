import { describe, expect, test } from "bun:test";
import { accountFailureMessage } from "@/components/sections/account/accountFailure";
const t = (key) => `t:${key}`;

describe("accountFailureMessage", () => {
  test("not enabled", () => {
    expect(accountFailureMessage(t, { kind: "not_enabled" }));
  });
  test("unreachable", () => {
    expect(accountFailureMessage(t, { kind: "unreachable" }));
  });
  test("unavailable", () => {
    expect(accountFailureMessage(t, { kind: "unavailable" }));
  });
  test("failed with message", () => {
    expect(accountFailureMessage(t, { kind: "failed", message: "Server said no" }));
  });
  test("failed without message", () => {
    expect(accountFailureMessage(t, { kind: "failed" }));
  });
  test("failed with empty message", () => {
    expect(accountFailureMessage(t, { kind: "failed", message: "" }));
  });
  test("unknown kind", () => {
    expect(accountFailureMessage(t, { kind: "other" }));
  });
});
