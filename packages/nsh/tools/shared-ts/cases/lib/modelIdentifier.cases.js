import { describe, expect, test } from "bun:test";
import { formatModelSelection, parseModelIdentifier, parseModelSelection } from "@/lib/modelIdentifier";

describe("parseModelIdentifier", () => {
  test("empty and undefined", () => {
    expect(parseModelIdentifier(undefined));
    expect(parseModelIdentifier(""));
  });
  test("provider/model", () => {
    expect(parseModelIdentifier("anthropic/claude-sonnet"));
  });
  test("model with more slashes", () => {
    expect(parseModelIdentifier("openrouter/meta/llama-3"));
  });
  test("no slash", () => {
    expect(parseModelIdentifier("gpt-4"));
  });
  test("leading slash", () => {
    expect(parseModelIdentifier("/model"));
  });
  test("trailing slash", () => {
    expect(parseModelIdentifier("provider/"));
  });
  test("just a slash", () => {
    expect(parseModelIdentifier("/"));
  });
  test("not trimmed", () => {
    expect(parseModelIdentifier(" p / m "));
  });
  test("variant kept in model id", () => {
    expect(parseModelIdentifier("p/m#high"));
  });
  test("unicode", () => {
    expect(parseModelIdentifier("провайдер/модель-\uD83D\uDE80"));
  });
});

describe("parseModelSelection", () => {
  test("null, undefined, blank", () => {
    expect(parseModelSelection(null));
    expect(parseModelSelection(undefined));
    expect(parseModelSelection("   "));
  });
  test("plain", () => {
    expect(parseModelSelection("openai/gpt-5"));
  });
  test("trimmed", () => {
    expect(parseModelSelection("  openai/gpt-5  "));
  });
  test("no slash or leading slash", () => {
    expect(parseModelSelection("gpt-5"));
    expect(parseModelSelection("/gpt-5"));
  });
  test("hash in provider", () => {
    expect(parseModelSelection("open#ai/gpt"));
  });
  test("embedded variant", () => {
    expect(parseModelSelection("openai/gpt-5#high"));
  });
  test("embedded empty variant", () => {
    expect(parseModelSelection("openai/gpt-5#"));
  });
  test("embedded variant with another hash", () => {
    expect(parseModelSelection("openai/gpt-5#a#b"));
  });
  test("empty model id", () => {
    expect(parseModelSelection("openai/"));
    expect(parseModelSelection("openai/#high"));
  });
  test("separate variant", () => {
    expect(parseModelSelection("openai/gpt-5", "low"));
    expect(parseModelSelection("openai/gpt-5", "  medium  "));
  });
  test("separate variant blank, null or with hash", () => {
    expect(parseModelSelection("openai/gpt-5", ""));
    expect(parseModelSelection("openai/gpt-5", "   "));
    expect(parseModelSelection("openai/gpt-5", null));
    expect(parseModelSelection("openai/gpt-5", "x#y"));
  });
  test("embedded variant wins over separate", () => {
    expect(parseModelSelection("openai/gpt-5#high", "low"));
    expect(parseModelSelection("openai/gpt-5#", "low"));
  });
  test("nested model path", () => {
    expect(parseModelSelection("openrouter/meta/llama#fast"));
  });
});

describe("formatModelSelection", () => {
  test("null and undefined", () => {
    expect(formatModelSelection(null));
    expect(formatModelSelection(undefined));
  });
  test("plain", () => {
    expect(formatModelSelection({ providerID: "openai", modelID: "gpt-5" }));
  });
  test("with variant", () => {
    expect(formatModelSelection({ providerID: "openai", modelID: "gpt-5", variant: "high" }));
  });
  test("trims all parts", () => {
    expect(formatModelSelection({ providerID: " openai ", modelID: " gpt-5 ", variant: " high " }));
  });
  test("blank variant", () => {
    expect(formatModelSelection({ providerID: "p", modelID: "m", variant: "  " }));
  });
  test("blank provider or model", () => {
    expect(formatModelSelection({ providerID: "", modelID: "m" }));
    expect(formatModelSelection({ providerID: "p", modelID: "  " }));
  });
  test("missing fields", () => {
    expect(formatModelSelection({}));
  });
  test("round trip", () => {
    for (const text of ["a/b", "a/b#c", "a/b/c#d"]) {
      expect([text, formatModelSelection(parseModelSelection(text))]);
    }
  });
});
