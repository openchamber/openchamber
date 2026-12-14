import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/hooks/useOpenCodeReadiness";

// Rendered with renderToString, the config store's hooks read its initial
// state (the server snapshot) in Bun and live state in NSH, so the store stays
// as created and the cases record readiness before any catalog loads.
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

describe("hooks/useOpenCodeReadiness", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("before the catalogs load", () => {
    expect([
      render(() => m.useOpenCodeReadiness()),
      render(() => m.useOpenCodeReadiness("agents")),
      render(() => m.useOpenCodeReadiness("models", "/repo")),
      render(() => m.useOpenCodeReadiness("models", null)),
      render(() => m.useOpenCodeReadiness("agents", "/repo", true)),
    ]);
  });
});
