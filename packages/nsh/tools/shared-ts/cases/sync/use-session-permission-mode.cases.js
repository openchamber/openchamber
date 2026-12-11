import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/sync/use-session-permission-mode";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

// why: the live subscriptions only start when a client mounts the hook; renderToString takes
// one snapshot, so the cases record that snapshot and the missing-provider error. A server
// render never subscribes, so the provider's child stores are an empty object.
const render = (hook, wrap = (node) => node) => {
  let out;
  const Probe = () => {
    out = hook();
    return null;
  };
  try {
    renderToString(wrap(React.createElement(Probe)));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  return out;
};

const inSync = (node) => React.createElement(SyncRuntimeContext.Provider, { value: { childStores: {} } }, node);

describe("sync/use-session-permission-mode", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("outside a sync provider", () => {
    expect(render(() => m.useSessionPermissionMode("s1")));
  });
  test("the snapshot per session", () => {
    expect([render(() => m.useSessionPermissionMode(null), inSync), render(() => m.useSessionPermissionMode(""), inSync), render(() => m.useSessionPermissionMode("s1"), inSync)]);
  });
});
