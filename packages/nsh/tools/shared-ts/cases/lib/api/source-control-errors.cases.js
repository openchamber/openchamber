import { describe, expect, test } from "bun:test";
import { SourceControlInstanceAliasError, SourceControlInstanceOtherProviderError } from "@/lib/api/source-control-errors";

describe("SourceControlInstanceOtherProviderError", () => {
  test("fields", () => {
    const error = new SourceControlInstanceOtherProviderError("belongs to gitlab", "gitlab");
    expect({ name: error.name, message: error.message, provider: error.provider, isError: error instanceof Error });
  });
  test("empty message", () => {
    const error = new SourceControlInstanceOtherProviderError("", "");
    expect([error.message, error.provider, String(error)]);
  });
  test("thrown", () => {
    expect(() => {
      throw new SourceControlInstanceOtherProviderError("other", "github");
    }).toThrow("other");
  });
});

describe("SourceControlInstanceAliasError", () => {
  test("invalid", () => {
    const error = new SourceControlInstanceAliasError("bad alias", "invalid", "my alias!");
    expect({ name: error.name, message: error.message, reason: error.reason, alias: error.alias });
  });
  test("taken", () => {
    const error = new SourceControlInstanceAliasError("taken", "taken", "work");
    expect({ name: error.name, reason: error.reason, alias: error.alias, string: String(error), own: error instanceof SourceControlInstanceAliasError, other: error instanceof SourceControlInstanceOtherProviderError });
  });
});
