import { describe, expect, test } from "bun:test";
import { withZenName } from "@/lib/opencode/providerDisplayName";

describe("withZenName", () => {
  test("opencode is renamed", () => {
    expect(withZenName({ id: "opencode", name: "OpenCode" }));
  });
  test("extra fields are kept", () => {
    expect(withZenName({ id: "opencode", name: "", env: ["KEY"] }));
  });
  test("new object for opencode", () => {
    const input = { id: "opencode", name: "x" };
    expect(withZenName(input) === input);
  });
  test("other providers unchanged and same object", () => {
    const input = { id: "anthropic", name: "Anthropic" };
    expect(withZenName(input));
    expect(withZenName(input) === input);
  });
  test("near misses", () => {
    expect(["OpenCode", "opencode-go", " opencode", ""].map((id) => withZenName({ id, name: "N" })));
  });
});
