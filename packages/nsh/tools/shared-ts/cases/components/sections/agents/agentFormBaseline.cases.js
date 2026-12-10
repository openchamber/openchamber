import { describe, expect, test } from "bun:test";
import { sameFields } from "@/components/sections/agents/agentFormBaseline";
const base = {
  description: "Reviews code",
  mode: "subagent",
  model: "provider/model",
  variant: "",
  steps: 10,
  temperature: 0.2,
  topP: undefined,
  system: "You review.",
  color: "#ff0000"
};

describe("sameFields", () => {
  test("identical", () => {
    expect(sameFields(base, { ...base }));
  });
  test("ignores extra name and scope", () => {
    expect(sameFields({ ...base, draftName: "a", draftScope: "user" }, { ...base, draftName: "b", draftScope: "project" }));
  });
  for (const field of Object.keys(base)) {
    test(`differs in ${field}`, () => {
      expect(sameFields(base, { ...base, [field]: field === "steps" || field === "temperature" || field === "topP" ? 7 : "changed" }));
    });
  }
  test("undefined vs 0 steps", () => {
    expect(sameFields({ ...base, steps: undefined }, { ...base, steps: 0 }));
  });
  test("NaN temperature", () => {
    expect(sameFields({ ...base, temperature: Number.NaN }, { ...base, temperature: Number.NaN }));
  });
});
