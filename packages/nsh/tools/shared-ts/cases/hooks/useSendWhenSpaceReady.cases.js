import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/hooks/useSendWhenSpaceReady";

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

const composer = { draftKey: "d1", providerId: "anthropic", modelId: "claude" };
const pending = { spaceId: "0123456789ab", directory: "/spaces/0123456789ab/repo", draftKey: "d1", model: { providerId: "anthropic", modelId: "claude" } };

describe("useSendWhenSpaceReady", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("the reader returns what was shown at the render", () => {
    const settled = [];
    const settle = (p, send) => settled.push([p.spaceId, send]);
    const read = (args) => {
      const reader = render(() => m.useSendWhenSpaceReady(...args));
      return reader instanceof Function ? reader() : reader;
    };
    expect([
      read([null, composer, null, settle]),
      read([pending, composer, { providerId: "google", modelId: "gemini" }, settle]),
      read([pending, { draftKey: null, providerId: "", modelId: "" }, null, settle]),
      settled,
    ]);
  });
});
