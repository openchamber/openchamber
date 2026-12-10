import { describe, expect, test } from "bun:test";
import { ContextPanelHeaderSlotContext, useInContextPanelHeader } from "@/components/layout/contextPanelHeaderSlotContext";

describe("ContextPanelHeaderSlotContext", () => {
  test("exports a context and a hook", () => {
    expect(ContextPanelHeaderSlotContext === null);
    expect(Object.keys(ContextPanelHeaderSlotContext).includes("Provider"));
    expect(useInContextPanelHeader instanceof Function);
  });
});
