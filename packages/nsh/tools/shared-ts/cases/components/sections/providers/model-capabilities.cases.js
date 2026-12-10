import { describe, expect, test } from "bun:test";
import {
  editableCapabilities,
  MODEL_CAPABILITIES,
  resolveDiscoveredCapabilities
} from "@/components/sections/providers/model-capabilities";

describe("MODEL_CAPABILITIES", () => {
  test("constant", () => {
    expect(MODEL_CAPABILITIES);
  });
});

describe("editableCapabilities", () => {
  test("undefined", () => {
    expect(editableCapabilities(undefined));
  });
  test("empty object", () => {
    expect(editableCapabilities({}));
  });
  test("empty arrays", () => {
    expect(editableCapabilities({ input: [], output: [] }));
  });
  test("filters unknown values", () => {
    expect(editableCapabilities({ input: ["text", "image", "embedding", "PDF", "pdf"], output: ["audio", "nope"] }));
  });
  test("only input given", () => {
    expect(editableCapabilities({ input: ["video"] }));
  });
});

describe("resolveDiscoveredCapabilities", () => {
  test("both undefined", () => {
    expect(resolveDiscoveredCapabilities(undefined, undefined));
  });
  test("provider wins", () => {
    expect(resolveDiscoveredCapabilities({ tools: false, input: ["text"], output: ["text"] }, { tools: true, input: ["image"], output: ["audio"] }));
  });
  test("catalog fills gaps", () => {
    expect(resolveDiscoveredCapabilities({ input: ["text"] }, { tools: true, input: ["image"], output: ["audio"] }));
  });
  test("catalog only", () => {
    expect(resolveDiscoveredCapabilities(undefined, { tools: false }));
  });
  test("provider empty arrays kept", () => {
    expect(resolveDiscoveredCapabilities({ input: [], output: [] }, { input: ["text"], output: ["text"] }));
  });
});
