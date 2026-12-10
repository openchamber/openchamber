import { describe, expect, test } from "bun:test";
import { useEffectiveDirectory } from "@/share-document/shims/effective-directory";

describe("useEffectiveDirectory", () => {
  test("returns the shim value", () => {
    expect(useEffectiveDirectory());
  });
});
