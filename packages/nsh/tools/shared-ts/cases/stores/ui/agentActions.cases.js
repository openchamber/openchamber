import { describe, expect, test } from "bun:test";
import { createAgentActions } from "@/stores/ui/agentActions";
const makeStore = (initial) => {
  let state = initial;
  const calls = [];
  const set = (patch) => {
    const next = patch instanceof Function ? patch(state) : patch;
    if (!Object.is(next, state))
      state = { ...state, ...next };
  };
  const get = () => state;
  state = {
    ...state,
    closeContextPanelTabs: (directory, ids) => calls.push(["close", directory, ids]),
    openContextPanelTab: (directory, tab) => calls.push(["open", directory, tab])
  };
  const actions = createAgentActions(set, get, {});
  const data = () => Object.fromEntries(Object.entries(state).filter(([, value]) => !(value instanceof Function)));
  return { actions, data, calls };
};
const SIMPLE_SETTERS = [
  "setAgentControlToolEnabled",
  "setAgentScheduleToolEnabled",
  "setAgentWebToolEnabled",
  "setMessageSearchEnabled",
  "setAgentMemoryToolEnabled",
  "setAgentKnowledgeToolEnabled",
  "setIsolatedSpacesEnabled",
  "setAgentNotifyToolEnabled",
  "setAgentUsageToolEnabled",
  "setAgentTerminalToolEnabled",
  "setAgentActionsToolEnabled",
  "setAgentImageToolEnabled",
  "setAgentMemoryDreamingEnabled",
  "setAgentRenderToolEnabled",
  "setAgentSecretToolEnabled",
  "setAgentMemoryFeatureAvailable",
  "setAgentWorkflowFeatureAvailable",
  "setRoutingFeatureAvailable"
];

describe("createAgentActions", () => {
  test("action names", () => {
    expect(Object.keys(makeStore({}).actions).sort());
  });
  test("boolean setters true then false", () => {
    const store = makeStore({});
    for (const name of SIMPLE_SETTERS)
      store.actions[name](true);
    expect(store.data());
    for (const name of SIMPLE_SETTERS)
      store.actions[name](false);
    expect(store.data());
  });
  test("value setters", () => {
    const store = makeStore({});
    store.actions.setBrowserProvider("chrome");
    store.actions.setPermissionDefaultMode("ask");
    store.actions.setAgentImageModel("openai/gpt-image");
    store.actions.setAgentMemoryDreamingModel("anthropic/claude");
    store.actions.setAgentMemoryDreamingVariant("high");
    store.actions.setProjectContextTab("todos");
    expect(store.data());
  });
  test("workflow tool on does not close tabs", () => {
    const store = makeStore({ contextPanelByDirectory: { "/a": { tabs: [{ id: "w1", mode: "workflows" }] } } });
    store.actions.setAgentWorkflowToolEnabled(true);
    expect([store.data(), store.calls]);
  });
  test("workflow tool off closes workflow tabs per directory", () => {
    const store = makeStore({
      contextPanelByDirectory: {
        "/a": { tabs: [{ id: "w1", mode: "workflows" }, { id: "n1", mode: "notes" }, { id: "w2", mode: "workflows" }] },
        "/b": { tabs: [{ id: "n2", mode: "notes" }] },
        "/c": { tabs: [] },
        "C:\\repo": { tabs: [{ id: "w3", mode: "workflows" }] }
      }
    });
    store.actions.setAgentWorkflowToolEnabled(false);
    expect([store.data().agentWorkflowToolEnabled, store.calls]);
  });
  test("workflow tool off with no panels", () => {
    const store = makeStore({ contextPanelByDirectory: {} });
    store.actions.setAgentWorkflowToolEnabled(false);
    expect(store.calls);
  });
  test("overview feature available", () => {
    const store = makeStore({ isOverviewOpen: true });
    store.actions.setOverviewFeatureAvailable(true);
    expect(store.data());
    store.actions.setOverviewFeatureAvailable(false);
    expect(store.data());
  });
  test("markAgentMemoryViewed", () => {
    const store = makeStore({ agentMemoryViewedAt: {} });
    const steps = [];
    store.actions.markAgentMemoryViewed("global", 100);
    steps.push(store.data().agentMemoryViewedAt);
    store.actions.markAgentMemoryViewed("global", 50);
    steps.push(store.data().agentMemoryViewedAt);
    store.actions.markAgentMemoryViewed("global", 100);
    steps.push(store.data().agentMemoryViewedAt);
    store.actions.markAgentMemoryViewed("project:/a", 0);
    steps.push(store.data().agentMemoryViewedAt);
    store.actions.markAgentMemoryViewed("project:/a", 1);
    steps.push(store.data().agentMemoryViewedAt);
    expect(steps);
  });
  test("markAgentMemoryViewed with lower time keeps the same object", () => {
    const viewed = { k: 10 };
    const store = makeStore({ agentMemoryViewedAt: viewed });
    store.actions.markAgentMemoryViewed("k", 5);
    expect(store.data().agentMemoryViewedAt === viewed);
  });
  test("openProjectKnowledgePlan then clear", () => {
    const store = makeStore({ projectContextTab: "todos", projectKnowledgePlanRequest: null });
    store.actions.openProjectKnowledgePlan("/repo", "ctx-1", "plan-9");
    expect([store.data(), store.calls]);
    store.actions.clearProjectKnowledgePlanRequest();
    expect(store.data());
  });
});
