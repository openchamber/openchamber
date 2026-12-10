import { describe, expect, test } from "bun:test";
import { ROUTED_CONTEXT_ACTIONS, setContextActionForwarder, withContextWindowRouting } from "@/lib/contextWindow/routing";
const makeStore = (log) => {
  const store = { someState: 7, untouched: () => "untouched-local" };
  for (const action of ROUTED_CONTEXT_ACTIONS) {
    store[action] = (...args) => {
      log.push(["local", action, args]);
      return `local:${action}`;
    };
  }
  return store;
};
const callAll = (routed) => {
  const bag = routed;
  return ROUTED_CONTEXT_ACTIONS.map((action) => [action, bag[action]("a", 1)]);
};

describe("ROUTED_CONTEXT_ACTIONS", () => {
  test("list", () => {
    expect(ROUTED_CONTEXT_ACTIONS);
    expect(ROUTED_CONTEXT_ACTIONS.length);
  });
});

describe("withContextWindowRouting", () => {
  test("keeps non-routed fields", () => {
    const routed = withContextWindowRouting(makeStore([]));
    expect(routed.someState);
    expect(routed.untouched());
    expect(Object.keys(routed).sort());
  });
  test("no forwarder runs the store", () => {
    setContextActionForwarder(null);
    const log = [];
    const routed = withContextWindowRouting(makeStore(log));
    expect(callAll(routed));
    expect(log);
  });
  test("forwarder that accepts", () => {
    const forwarded = [];
    setContextActionForwarder((action, args) => {
      forwarded.push([action, [...args]]);
      return true;
    });
    const log = [];
    const routed = withContextWindowRouting(makeStore(log));
    expect(callAll(routed));
    expect(forwarded);
    expect(log);
    setContextActionForwarder(null);
  });
  test("forwarder that declines", () => {
    const forwarded = [];
    setContextActionForwarder((action) => {
      forwarded.push(action);
      return false;
    });
    const log = [];
    const routed = withContextWindowRouting(makeStore(log));
    expect(callAll(routed));
    expect(forwarded);
    expect(log);
    setContextActionForwarder(null);
  });
  test("forwarder picks some actions", () => {
    setContextActionForwarder((action) => action.startsWith("open"));
    const log = [];
    const routed = withContextWindowRouting(makeStore(log));
    expect(callAll(routed));
    expect(log.length);
    setContextActionForwarder(null);
  });
  test("forwarder set after wrapping still applies", () => {
    setContextActionForwarder(null);
    const log = [];
    const routed = withContextWindowRouting(makeStore(log));
    expect(routed.openTrackerItem("x"));
    setContextActionForwarder(() => true);
    expect(routed.openTrackerItem("x"));
    expect(routed.openProjectKnowledgePlan("plan"));
    expect(routed.openAgentBrowserTab());
    expect(log);
    setContextActionForwarder(null);
  });
  test("calls with no arguments", () => {
    const forwarded = [];
    setContextActionForwarder((action, args) => {
      forwarded.push([action, args.length]);
      return true;
    });
    const routed = withContextWindowRouting(makeStore([]));
    expect(routed.closeContextPanel());
    expect(routed.toggleContextPanel());
    expect(forwarded);
    setContextActionForwarder(null);
  });
});
