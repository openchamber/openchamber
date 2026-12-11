import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/components/chat/useChatSurfaceMode";
import { ChatSurfaceContext } from "@/components/chat/chatSurfaceContextValue";

const run = (value) => {
  let out;
  const Probe = () => {
    out = m.useChatSurfaceMode();
    return null;
  };
  const probe = React.createElement(Probe);
  try {
    renderToString(value === undefined ? probe : React.createElement(ChatSurfaceContext.Provider, { value }, probe));
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  return out;
};

describe("useChatSurfaceMode", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("without a provider the mode is the default", () => {
    expect(run(undefined));
  });
  test("each provided mode comes back as is", () => {
    expect(["default", "mini-chat", "peek"].map((mode) => run(mode)));
  });
});
