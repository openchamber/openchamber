import { describe, expect, test } from "bun:test";
import { selectWorkflowsShown, selectWorkflowsSurfaceAvailable } from "@/lib/workflows/availability";

describe("selectWorkflowsShown", () => {
  test("all four flag combinations", () => {
    expect([
      selectWorkflowsShown({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true }),
      selectWorkflowsShown({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: false }),
      selectWorkflowsShown({ agentWorkflowFeatureAvailable: false, agentWorkflowToolEnabled: true }),
      selectWorkflowsShown({ agentWorkflowFeatureAvailable: false, agentWorkflowToolEnabled: false })
    ]);
  });
});

describe("selectWorkflowsSurfaceAvailable", () => {
  test("available", () => {
    expect(selectWorkflowsSurfaceAvailable({ agentWorkflowFeatureAvailable: true }));
  });
  test("unavailable", () => {
    expect(selectWorkflowsSurfaceAvailable({ agentWorkflowFeatureAvailable: false }));
  });
});
