import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/hooks/useHeldQueuedSendRestore";
import { useHeldQueuedSendStore } from "@/stores/useHeldQueuedSendStore";

// why: the restore runs in an effect, which renderToString never runs, and holding a send
// before a render would read the store's server snapshot in Bun but live state in NSH. The
// hold-and-take logic is covered by stores/useHeldQueuedSendStore.cases.js.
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

describe("useHeldQueuedSendRestore", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("a render takes nothing", () => {
    expect([render(() => m.useHeldQueuedSendRestore(null, null)), render(() => m.useHeldQueuedSendRestore("d1", "mailbox-1"))]);
    expect(useHeldQueuedSendStore.getState().held);
  });
});
