import { describe, expect, test } from "bun:test";
import {
  BUILTIN_STARTERS,
  COMMAND_FALLBACK_ICON,
  DEFAULT_GLOBAL_STARTERS,
  SKILL_FALLBACK_ICON,
  getBuiltInStarter,
  normalizeStarterLabel,
  sameStarter,
  sanitizeStarterRefs,
  starterKey
} from "@/lib/draftStarters";

describe("constants", () => {
  test("built-in starters", () => {
    expect(BUILTIN_STARTERS);
  });
  test("default global starters", () => {
    expect(DEFAULT_GLOBAL_STARTERS);
  });
  test("fallback icons", () => {
    expect([COMMAND_FALLBACK_ICON, SKILL_FALLBACK_ICON]);
  });
});

describe("getBuiltInStarter", () => {
  test("known names", () => {
    expect(getBuiltInStarter("explore"));
    expect(getBuiltInStarter("new-extension"));
  });
  test("unknown name", () => {
    expect(getBuiltInStarter("nope"));
  });
  test("empty and case mismatch", () => {
    expect(getBuiltInStarter(""));
    expect(getBuiltInStarter("Explore"));
    expect(getBuiltInStarter("/explore"));
  });
});

describe("starterKey", () => {
  test("command and skill", () => {
    expect(starterKey({ type: "command", name: "debug" }));
    expect(starterKey({ type: "skill", name: "my:skill" }));
  });
  test("empty name", () => {
    expect(starterKey({ type: "skill", name: "" }));
  });
});

describe("sameStarter", () => {
  test("equal", () => {
    expect(sameStarter({ type: "command", name: "a" }, { type: "command", name: "a" }));
  });
  test("different type", () => {
    expect(sameStarter({ type: "command", name: "a" }, { type: "skill", name: "a" }));
  });
  test("different name", () => {
    expect(sameStarter({ type: "skill", name: "a" }, { type: "skill", name: "A" }));
  });
});

describe("normalizeStarterLabel", () => {
  test("leading slash and dashes", () => {
    expect(normalizeStarterLabel("/plan-feature"));
  });
  test("underscores and repeated separators", () => {
    expect(normalizeStarterLabel("catch__up--now"));
  });
  test("whitespace runs", () => {
    expect(normalizeStarterLabel("  many   spaces\there "));
  });
  test("already capitalized", () => {
    expect(normalizeStarterLabel("Review"));
  });
  test("empty", () => {
    expect(normalizeStarterLabel(""));
  });
  test("only a slash", () => {
    expect(normalizeStarterLabel("/"));
  });
  test("only separators", () => {
    expect(normalizeStarterLabel("--_"));
  });
  test("double slash keeps the second", () => {
    expect(normalizeStarterLabel("//x"));
  });
  test("unicode", () => {
    expect(normalizeStarterLabel("/огляд-коду"));
    expect(normalizeStarterLabel("ßtraße"));
    expect(normalizeStarterLabel("\uD83D\uDE80-launch"));
  });
});

describe("sanitizeStarterRefs", () => {
  test("not an array", () => {
    expect(sanitizeStarterRefs(null));
    expect(sanitizeStarterRefs(undefined));
    expect(sanitizeStarterRefs("command:a"));
    expect(sanitizeStarterRefs({ type: "command", name: "a" }));
  });
  test("empty array", () => {
    expect(sanitizeStarterRefs([]));
  });
  test("valid entries", () => {
    expect(sanitizeStarterRefs([{ type: "command", name: "debug" }, { type: "skill", name: "writer" }]));
  });
  test("trims names and drops extra fields", () => {
    expect(sanitizeStarterRefs([{ type: "skill", name: "  pad  ", extra: 1 }]));
  });
  test("drops invalid entries", () => {
    expect(sanitizeStarterRefs([
      null,
      0,
      "x",
      [],
      { type: "agent", name: "a" },
      { type: "command" },
      { type: "command", name: 5 },
      { type: "command", name: "   " },
      { name: "a" }
    ]));
  });
  test("dedupes by type and trimmed name", () => {
    expect(sanitizeStarterRefs([
      { type: "command", name: "a" },
      { type: "command", name: " a " },
      { type: "skill", name: "a" },
      { type: "command", name: "A" }
    ]));
  });
});
