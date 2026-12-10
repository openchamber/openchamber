import { describe, expect, test } from "bun:test";
import { searchScopeQuery } from "@/lib/search/omniQuery";

describe("searchScopeQuery", () => {
  test("everything and titles", () => {
    expect([searchScopeQuery("everything"), searchScopeQuery("titles")]);
  });
  test("message authors", () => {
    expect([searchScopeQuery("user"), searchScopeQuery("assistant"), searchScopeQuery("reasoning")]);
  });
});
