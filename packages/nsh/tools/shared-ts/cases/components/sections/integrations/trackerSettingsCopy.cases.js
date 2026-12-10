import { describe, expect, test } from "bun:test";
import { trackerSettingsCopy } from "@/components/sections/integrations/trackerSettingsCopy";

describe("trackerSettingsCopy", () => {
  test("linear", () => {
    expect(trackerSettingsCopy("linear"));
  });
  test("generic tracker", () => {
    expect(trackerSettingsCopy("jira"));
  });
  test("empty id", () => {
    expect(trackerSettingsCopy(""));
  });
  test("case sensitive id", () => {
    expect(trackerSettingsCopy("Linear") === trackerSettingsCopy("jira"));
  });
  test("same object each call", () => {
    expect(trackerSettingsCopy("linear") === trackerSettingsCopy("linear"));
  });
  test("prototype key falls back", () => {
    expect(trackerSettingsCopy("constructor"));
  });
});
