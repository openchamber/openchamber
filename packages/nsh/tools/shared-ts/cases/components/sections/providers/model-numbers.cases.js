import { describe, expect, test } from "bun:test";
import {
  declaredPriceFields,
  modelNumberConfig,
  modelNumberErrors,
  NO_PRICES,
  readStoredPrices
} from "@/components/sections/providers/model-numbers";
const t = (key) => `t:${key}`;
const model = (overrides = {}) => ({
  id: "m1",
  contextWindow: "",
  maxOutputTokens: "",
  ...NO_PRICES,
  ...overrides
});

describe("NO_PRICES", () => {
  test("constant", () => {
    expect(NO_PRICES);
  });
});

describe("declaredPriceFields", () => {
  test("undefined", () => {
    expect(declaredPriceFields(undefined));
  });
  test("input and output", () => {
    expect(declaredPriceFields({ input: 3, output: 15 }));
  });
  test("with cache", () => {
    expect(declaredPriceFields({ input: 0.5, output: 0.0000001, cache: { read: 0, write: 1.25 } }));
  });
  test("cache read only", () => {
    expect(declaredPriceFields({ input: 1, output: 2, cache: { read: 0.1 } }));
  });
});

describe("readStoredPrices", () => {
  test("undefined cost", () => {
    expect(readStoredPrices(undefined, "m1"));
  });
  test("single price", () => {
    expect(readStoredPrices({ input: 1, output: 2 }, "m1"));
  });
  test("single tiered price", () => {
    expect(readStoredPrices({ input: 1, output: 2, tier: { type: "context", size: 200000 } }, "m1"));
  });
  test("array with base entry", () => {
    expect(readStoredPrices([
      { input: 5, output: 6, tier: { type: "context", size: 200000 } },
      { input: 1, output: 2, cache: { read: 0.1, write: 0.2 } }
    ], "m2"));
  });
  test("array of tiers only", () => {
    expect(readStoredPrices([{ input: 5, output: 6, tier: { type: "context", size: 1 } }], "m1"));
  });
  test("empty array", () => {
    expect(readStoredPrices([], "m1"));
  });
});

describe("modelNumberErrors", () => {
  test("all empty", () => {
    expect(modelNumberErrors(model(), t));
  });
  test("valid limits", () => {
    expect(modelNumberErrors(model({ contextWindow: " 200000 ", maxOutputTokens: "8192" }), t));
  });
  test("invalid limits", () => {
    expect(modelNumberErrors(model({ contextWindow: "0", maxOutputTokens: "1.5" }), t));
  });
  test("limit beyond safe integer", () => {
    expect(modelNumberErrors(model({ contextWindow: "9007199254740993" }), t));
  });
  test("negative limit", () => {
    expect(modelNumberErrors(model({ maxOutputTokens: "-5" }), t));
  });
  test("cache price only requires input and output", () => {
    expect(modelNumberErrors(model({ cacheReadPrice: "0.1" }), t));
  });
  test("valid prices", () => {
    expect(modelNumberErrors(model({ inputPrice: "3", outputPrice: ".5", cacheReadPrice: "1e-3", cacheWritePrice: "2." }), t));
  });
  test("decimal comma", () => {
    expect(modelNumberErrors(model({ inputPrice: "0,25", outputPrice: ",5" }), t));
  });
  test("invalid prices", () => {
    expect(modelNumberErrors(model({ inputPrice: "abc", outputPrice: "-1", cacheReadPrice: "1,2,3", cacheWritePrice: "1e" }), t));
  });
  test("overflowing price", () => {
    expect(modelNumberErrors(model({ inputPrice: "1e400", outputPrice: "1" }), t));
  });
  test("untouched saved prices skip checks", () => {
    const fields = { inputPrice: "bad", outputPrice: "", cacheReadPrice: "", cacheWritePrice: "" };
    expect(modelNumberErrors(model({ ...fields, savedPrices: { ...fields, modelID: "m1" } }), t));
  });
  test("saved prices for another model id", () => {
    const fields = { inputPrice: "bad", outputPrice: "", cacheReadPrice: "", cacheWritePrice: "" };
    expect(modelNumberErrors(model({ ...fields, id: " m2 ", savedPrices: { ...fields, modelID: "m1" } }), t));
  });
  test("saved prices with trimmed id match", () => {
    const fields = { inputPrice: "1", outputPrice: "2", cacheReadPrice: "", cacheWritePrice: "" };
    expect(modelNumberErrors(model({ ...fields, id: "  m1  ", savedPrices: { ...fields, modelID: "m1" } }), t));
  });
});

describe("modelNumberConfig", () => {
  test("all empty", () => {
    expect(modelNumberConfig(model()));
  });
  test("limits only", () => {
    expect(modelNumberConfig(model({ contextWindow: "128000", maxOutputTokens: "4096" })));
  });
  test("one invalid limit", () => {
    expect(modelNumberConfig(model({ contextWindow: "abc", maxOutputTokens: "4096" })));
  });
  test("prices without cache", () => {
    expect(modelNumberConfig(model({ inputPrice: "3", outputPrice: "15" })));
  });
  test("prices with cache", () => {
    expect(modelNumberConfig(model({ inputPrice: "3", outputPrice: "15", cacheReadPrice: "0,3", cacheWritePrice: "3.75" })));
  });
  test("prices with one cache value", () => {
    expect(modelNumberConfig(model({ inputPrice: "0", outputPrice: "0", cacheWritePrice: "1" })));
  });
  test("missing output price, nothing saved", () => {
    expect(modelNumberConfig(model({ inputPrice: "3" })));
  });
  test("cleared prices with saved prices", () => {
    const saved = { inputPrice: "3", outputPrice: "15", cacheReadPrice: "", cacheWritePrice: "", modelID: "m1" };
    expect(modelNumberConfig(model({ savedPrices: saved })));
  });
  test("untouched saved prices", () => {
    const fields = { inputPrice: "3", outputPrice: "15", cacheReadPrice: "", cacheWritePrice: "" };
    expect(modelNumberConfig(model({ ...fields, contextWindow: "1000", savedPrices: { ...fields, modelID: "m1" } })));
  });
  test("edited saved prices", () => {
    const fields = { inputPrice: "3", outputPrice: "15", cacheReadPrice: "", cacheWritePrice: "" };
    expect(modelNumberConfig(model({ ...fields, inputPrice: "4", savedPrices: { ...fields, modelID: "m1" } })));
  });
  test("exponent prices", () => {
    expect(modelNumberConfig(model({ inputPrice: "1E-6", outputPrice: "2e+3" })));
  });
});
