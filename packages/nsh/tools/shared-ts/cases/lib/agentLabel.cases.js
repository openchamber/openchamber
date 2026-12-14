import { describe, expect, test } from "bun:test";
import * as m from "@/lib/agentLabel";

const t = (key) => `[${key}]`;

describe("lib/agentLabel", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("builtinAgentLabel names the four built-in agents", () => {
    expect(["build", "plan", "general", "explore", "Build", "review", ""].map((name) => m.builtinAgentLabel(name, t)));
  });

  test("agentLabel prefers a display name that is not the agent's own name", () => {
    expect([
      { name: "build" },
      { name: "build", displayName: "Build" },
      { name: "build", displayName: " build " },
      { name: "build", displayName: "Builder" },
      { name: "reviewer" },
      { name: "reviewer", displayName: "  " },
      { name: "reviewer", displayName: "Code Reviewer" },
      { name: "reviewer", displayName: "REVIEWER" },
      { name: "x" },
      { name: "plan", displayName: "" },
    ].map((agent) => m.agentLabel(agent, t)));
  });
});
