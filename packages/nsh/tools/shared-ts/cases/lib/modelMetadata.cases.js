import { describe, expect, test } from "bun:test";
import { mergeModelMetadataWithLiveModel } from "@/lib/modelMetadata";
const meta = (value) => value;

describe("mergeModelMetadataWithLiveModel", () => {
  test("no limits anywhere returns metadata", () => {
    expect(mergeModelMetadataWithLiveModel("p", { id: "m" }));
    expect(mergeModelMetadataWithLiveModel("p", { id: "m" }, meta({ id: "m", providerId: "p", name: "M" })));
  });
  test("live limits without metadata", () => {
    expect(mergeModelMetadataWithLiveModel("anthropic", { id: "claude", name: "Claude", limit: { context: 200000, output: 8192 } }));
  });
  test("live limits without id or name", () => {
    expect(mergeModelMetadataWithLiveModel("p", { limit: { context: 1000 } }));
    expect(mergeModelMetadataWithLiveModel("p", { id: 5, name: null, limit: { output: 10 } }));
  });
  test("live limits override metadata", () => {
    expect(mergeModelMetadataWithLiveModel("p", { id: "m", limit: { context: 50 } }, meta({ id: "m", providerId: "p", limit: { context: 10, output: 20 }, cost: { input: 1 } })));
  });
  test("metadata limits used when live is missing", () => {
    expect(mergeModelMetadataWithLiveModel("p", { id: "m" }, meta({ id: "m", providerId: "p", limit: { context: 10 } })));
  });
  test("non-numeric or non-finite live values are ignored", () => {
    expect(mergeModelMetadataWithLiveModel("p", { id: "m", limit: { context: "100", output: Number.NaN } }));
    expect(mergeModelMetadataWithLiveModel("p", { id: "m", limit: { context: Number.POSITIVE_INFINITY } }, meta({ id: "m", providerId: "p", limit: { output: 5 } })));
  });
  test("limit not an object", () => {
    expect(mergeModelMetadataWithLiveModel("p", { id: "m", limit: 100 }));
    expect(mergeModelMetadataWithLiveModel("p", { id: "m", limit: null }));
  });
  test("zero limits count", () => {
    expect(mergeModelMetadataWithLiveModel("p", { id: "m", limit: { context: 0, output: 0 } }));
  });
  test("metadata without limit object", () => {
    expect(mergeModelMetadataWithLiveModel("p", { id: "m", limit: { output: 4096 } }, meta({ id: "x", providerId: "q", name: "Kept" })));
  });
});
