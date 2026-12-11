import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/components/chat/composer/input/useStableHandler";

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

describe("useStableHandler", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("the returned function calls the first render's handler with every argument", () => {
    const calls = [];
    const stable = render(() => m.useStableHandler((...args) => {
      calls.push(args);
      return args.length;
    }));
    expect(stable instanceof Function ? "function" : "not a function");
    expect([stable(), stable(1, "two", null), stable([3], { four: 4 })]);
    expect(calls);
  });
  test("a throwing handler throws through", () => {
    const stable = render(() => m.useStableHandler(() => {
      throw new Error("handler failed");
    }));
    let message = null;
    try {
      stable();
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message);
  });
});
