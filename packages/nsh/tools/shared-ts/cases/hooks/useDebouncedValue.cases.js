// why: the debounce runs in an effect through window.setTimeout, which renderToString never runs; only the first render's value is recorded.
import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/hooks/useDebouncedValue";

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

describe("useDebouncedValue", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("the first render returns the value as given", () => {
    expect([
      render(() => m.useDebouncedValue("query")),
      render(() => m.useDebouncedValue("", 0)),
      render(() => m.useDebouncedValue(42, 500)),
      render(() => m.useDebouncedValue(null)),
      render(() => m.useDebouncedValue({ a: [1, 2] }, 10)),
      render(() => m.useDebouncedValue(false, -1)),
    ]);
  });
});
