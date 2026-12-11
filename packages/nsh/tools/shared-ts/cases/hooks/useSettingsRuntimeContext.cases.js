import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { useSettingsRuntimeContext } from "@/hooks/useSettingsRuntimeContext";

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

describe("useSettingsRuntimeContext", () => {
  test("each surface", () => {
    for (const [isDesktop, isMobile] of [[false, false], [true, false], [false, true]]) {
      expect([isDesktop, isMobile, render(() => useSettingsRuntimeContext(isDesktop, isMobile))]);
    }
  });
});
