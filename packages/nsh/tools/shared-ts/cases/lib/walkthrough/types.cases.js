import { describe, expect, test } from "bun:test";
import { WalkthroughError } from "@/lib/walkthrough/types";
const fields = (error) => ({
  name: error.name,
  message: error.message,
  code: error.code,
  model: error.model,
  requiredChars: error.requiredChars,
  availableChars: error.availableChars,
  isError: error instanceof Error,
  isWalkthroughError: error instanceof WalkthroughError
});

describe("WalkthroughError", () => {
  test("message only", () => {
    expect(fields(new WalkthroughError("boom")));
  });
  test("as error value", () => {
    expect(new WalkthroughError("boom"));
  });
  test("with code", () => {
    expect(fields(new WalkthroughError("no model", { code: "no-model" })));
  });
  test("with all details", () => {
    expect(fields(new WalkthroughError("too small", {
      code: "context-too-small",
      model: { providerID: "openai", modelID: "gpt", source: "settings" },
      requiredChars: 120000,
      availableChars: 0
    })));
  });
  test("empty message and empty details", () => {
    expect(fields(new WalkthroughError("", {})));
  });
  test("unicode message", () => {
    expect(fields(new WalkthroughError("Помилка \uD83D\uDEA7", { code: "github-not-connected" })));
  });
  test("thrown and caught", () => {
    expect(() => {
      throw new WalkthroughError("x", { code: "invalid-walkthrough" });
    }).toThrow();
  });
});
