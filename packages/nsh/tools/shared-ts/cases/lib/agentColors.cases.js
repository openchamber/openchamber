import { describe, expect, test } from "bun:test";
import { configuredAgentColor, createAgentColorResolver, restingAgentColor } from "@/lib/agentColors";
const theme = (surface, syntax, success) => ({
  colors: { surface, syntax: { base: syntax }, status: { success } }
});
const darkTheme = theme({ background: "#151313", muted: "#1f1d1b", elevated: "#252321" }, { keyword: "#c678dd", type: "#e5c07b", function: "#61afef", number: "#d19a66", string: "#98c379", operator: "#56b6c2", variable: "#e06c75" }, "#22c55e");
const lightTheme = theme({ background: "#ffffff", muted: "#f4f4f5", elevated: "#fafafa" }, { keyword: "#7c3aed", type: "#b45309", function: "#2563eb", number: "#c2410c", string: "#15803d", operator: "#0e7490", variable: "#be123c" }, "#16a34a");
const greyTheme = theme({ background: "#808080", muted: "#808080", elevated: "#808080" }, { keyword: "#808080", type: "#808080", function: "#808080", number: "#808080", string: "#808080", operator: "#808080", variable: "#808080" }, "#808080");
const agents = [
  { name: "build", mode: "primary" },
  { name: "plan", mode: "primary" },
  { name: "explore", mode: "subagent" },
  { name: "review", mode: "subagent" },
  { name: "docs", mode: "all" },
  { name: "custom", color: "#123ABC" },
  { name: "migrated", color: "#AAAAAA" }
];

describe("configuredAgentColor", () => {
  test("valid hex", () => {
    expect(["#123abc", "#ABCDEF", "  #00ff00  "].map(configuredAgentColor));
  });
  test("empty and missing", () => {
    expect([null, undefined, "", "   "].map(configuredAgentColor));
  });
  test("invalid formats", () => {
    expect(["#abc", "123abc", "#12345g", "red", "#1234567", "var(--x)"].map(configuredAgentColor));
  });
  test("migrated placeholder", () => {
    expect(["#aaaaaa", "#AAAAAA", " #AaAaAa "].map(configuredAgentColor));
  });
});

describe("createAgentColorResolver", () => {
  const names = [undefined, "", "build", "plan", "explore", "review", "docs", "custom", "migrated", "unknown-agent", "агент"];
  test("dark theme", () => {
    const resolve = createAgentColorResolver(darkTheme, agents);
    expect(names.map((name) => resolve(name)));
  });
  test("light theme", () => {
    const resolve = createAgentColorResolver(lightTheme, agents);
    expect(names.map((name) => resolve(name)));
  });
  test("grey theme with no visible syntax colors", () => {
    const resolve = createAgentColorResolver(greyTheme, agents);
    expect(names.map((name) => resolve(name)));
  });
  test("no agents", () => {
    const resolve = createAgentColorResolver(darkTheme, []);
    expect(["build", "anything", "other"].map((name) => resolve(name)));
  });
  test("many agents wrap the palette", () => {
    const many = Array.from({ length: 20 }, (_, index) => ({ name: `agent-${index}` }));
    const resolve = createAgentColorResolver(darkTheme, many);
    expect(many.map((agent) => resolve(agent.name).color));
  });
  test("duplicate agent names", () => {
    const resolve = createAgentColorResolver(lightTheme, [{ name: "dup" }, { name: "dup", color: "#010203" }, { name: "dup" }]);
    expect(resolve("dup"));
  });
  test("configured color on build wins", () => {
    const resolve = createAgentColorResolver(darkTheme, [{ name: "build", color: "#ff0000" }]);
    expect(resolve("build"));
  });
  test("non-hex theme colors", () => {
    const odd = theme({ background: "white", muted: "white", elevated: "white" }, { keyword: "red", type: "blue", function: "green", number: "x", string: "y", operator: "z", variable: "w" }, "lime");
    const resolve = createAgentColorResolver(odd, [{ name: "a" }, { name: "b" }]);
    expect(["a", "b", "c"].map((name) => resolve(name)));
  });
});

describe("restingAgentColor", () => {
  test("values", () => {
    expect(["#123456", "var(--status-success)", ""].map(restingAgentColor));
  });
});
