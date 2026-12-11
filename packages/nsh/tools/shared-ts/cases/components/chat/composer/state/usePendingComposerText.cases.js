import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/components/chat/composer/state/usePendingComposerText";
import { useInputStore } from "@/sync/input-store";

// why: the hook only acts in an effect, which renderToString never runs, and a render after a
// write to the input store reads the server snapshot in Bun but live state in NSH. The cases
// record that a render consumes nothing and calls nobody.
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

const options = (calls, extra = {}) => ({
  target: null,
  text: { get: () => "draft" },
  setMessage: (text) => calls.push(["setMessage", text]),
  focus: () => calls.push(["focus"]),
  ...extra,
});

describe("usePendingComposerText", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("a render reads the pending text without consuming it", () => {
    const calls = [];
    const pending = () => [useInputStore.getState().pendingInputText, useInputStore.getState().pendingInputTarget];
    const before = pending();
    expect(render(() => m.usePendingComposerText(options(calls))));
    expect(render(() => m.usePendingComposerText(options(calls, { target: "t1", sessionId: "s1", holdSlashCommand: true, onSlashCommand: () => calls.push(["slash"]) }))));
    expect([before, pending(), calls]);
  });
});
