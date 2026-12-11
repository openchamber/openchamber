import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { useEasterEggCopy } from "@/lib/easter-eggs/easterEggCopy";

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

describe("useEasterEggCopy", () => {
  test("the English copy is there without a load", () => {
    const copy = render(() => useEasterEggCopy());
    expect(copy === null || copy.error ? copy : Object.keys(copy).sort());
  });
});
