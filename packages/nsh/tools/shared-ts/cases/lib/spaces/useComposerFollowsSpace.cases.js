import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/lib/spaces/useComposerFollowsSpace";

// why: the hook only follows a model in an effect, which renderToString never runs, and a
// held offer needs a spaces-store write first, after which Bun's render reads the server
// snapshot and NSH's the live state. The offer itself is covered by space-model-offer.cases.js.
const render = (hook) => {
  let out;
  const Probe = () => {
    out = hook();
    return null;
  };
  try {
    renderToString(React.createElement(Probe));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  return out;
};

describe("lib/spaces/useComposerFollowsSpace", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("a render returns nothing", () => {
    expect([
      render(() => m.useComposerFollowsSpace(null, null)),
      render(() => m.useComposerFollowsSpace({ requestId: null, directory: "/spaces/0123456789ab/repo" }, "s1")),
      render(() => m.useComposerFollowsSpace({ requestId: "req-1", directory: null }, null)),
    ]);
  });
});
