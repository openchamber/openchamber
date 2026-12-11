// why: what a hook returns after a publish needs a client render. Bun's renderToString reads
// the store's server snapshot (the initial state); NSH's react-dom/server shim reads the live one.
import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/lib/dictation/composerRecording";

const render = (hook, slot) => {
  let out;
  const Probe = () => {
    const value = hook();
    out = value && typeof value === "object" ? { ownerId: value.ownerId, slotId: value.slotId } : value;
    return null;
  };
  const probe = React.createElement(Probe);
  try {
    renderToString(slot === undefined ? probe : React.createElement(m.ComposerRecordingSlotContext.Provider, { value: slot }, probe));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  return out;
};

const readContext = (context) => {
  let out;
  const Probe = () => {
    out = React.useContext(context);
    return null;
  };
  renderToString(React.createElement(Probe));
  return out;
};

const recording = (ownerId, slotId) => ({ ownerId, slotId, view: { state: "recording" }, actions: {} });

describe("lib/dictation/composerRecording", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("context defaults", () => {
    expect([
      readContext(m.ComposerRecordingSlotContext),
      readContext(m.ComposerPromptReadOnlyContext),
      readContext(m.ComposerUnderMessageSelectionContext),
    ]);
  });
});
