import { describe, expect, test } from "bun:test";
import {
  locationPartsFrom,
  locationValueFrom,
  mcpSkillServer,
  SKILL_LOCATION_OPTIONS
} from "@/components/sections/skills/skillLocations";

describe("SKILL_LOCATION_OPTIONS", () => {
  test("constant", () => {
    expect(SKILL_LOCATION_OPTIONS);
  });
});

describe("locationValueFrom", () => {
  for (const scope of ["user", "project"]) {
    for (const source of ["opencode", "claude", "agents", "other"]) {
      test(`${scope} ${source}`, () => {
        expect(locationValueFrom(scope, source));
      });
    }
  }
});

describe("mcpSkillServer", () => {
  test("null", () => {
    expect(mcpSkillServer(null));
  });
  test("undefined", () => {
    expect(mcpSkillServer(undefined));
  });
  test("built-in with server prefix", () => {
    expect(mcpSkillServer({ name: "github:review", path: "<built-in>" }));
  });
  test("built-in with several colons", () => {
    expect(mcpSkillServer({ name: "a:b:c", path: "<built-in>" }));
  });
  test("built-in without colon", () => {
    expect(mcpSkillServer({ name: "review", path: "<built-in>" }));
  });
  test("built-in with leading colon", () => {
    expect(mcpSkillServer({ name: ":review", path: "<built-in>" }));
  });
  test("file path skill", () => {
    expect(mcpSkillServer({ name: "github:review", path: "/home/u/.opencode/skills/x/SKILL.md" }));
  });
  test("no path", () => {
    expect(mcpSkillServer({ name: "github:review" }));
  });
});

describe("locationPartsFrom", () => {
  for (const value of ["user-opencode", "project-opencode", "user-claude", "project-claude", "user-agents", "project-agents", "nonsense"]) {
    test(value, () => {
      expect(locationPartsFrom(value));
    });
  }
});
