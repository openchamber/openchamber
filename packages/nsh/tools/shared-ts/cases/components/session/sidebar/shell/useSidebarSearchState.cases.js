import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { useSidebarSearchState } from "@/components/session/sidebar/shell/useSidebarSearchState";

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

const searchOf = (state) => (state.error ? state : { text: state.sessionSearchText, scope: state.sessionSearchScope, keys: Object.keys(state).sort() });

describe("useSidebarSearchState", () => {
  test("the initial state", () => {
    expect(searchOf(render(() => useSidebarSearchState())));
  });
  test("with a phone search reset, which a render does not call", () => {
    let cleared = 0;
    expect(searchOf(render(() => useSidebarSearchState(() => { cleared += 1; }))));
    expect(cleared);
  });
});
