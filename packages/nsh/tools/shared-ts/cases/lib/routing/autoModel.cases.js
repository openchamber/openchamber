import { describe, expect, test } from "bun:test";
import { AUTO_MODEL_ID, AUTO_PROVIDER_ID, isAutoModel } from "@/lib/routing/autoModel";

describe("autoModel", () => {
  test("constants", () => {
    expect([AUTO_PROVIDER_ID, AUTO_MODEL_ID]);
  });
  test("auto pair", () => {
    expect(isAutoModel("openchamber", "auto"));
  });
  test("other pairs", () => {
    expect([
      isAutoModel("openchamber", "other"),
      isAutoModel("anthropic", "auto"),
      isAutoModel("OpenChamber", "auto"),
      isAutoModel("openchamber", "AUTO")
    ]);
  });
  test("missing values", () => {
    expect([isAutoModel(null, null), isAutoModel(undefined, "auto"), isAutoModel("openchamber", undefined), isAutoModel("", "")]);
  });
});
