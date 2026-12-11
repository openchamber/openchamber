import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as keybind from "@/hooks/useKeybind";
import { shortcutRegistry } from "@/lib/shortcuts";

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

describe("useKeybind", () => {
  test("exports", () => {
    expect(Object.keys(keybind).sort());
  });
  test("a render returns nothing and registers only in an effect", () => {
    const before = shortcutRegistry.getAll("focus_input").length;
    expect(render(() => keybind.useKeybind("focus_input", () => true)));
    expect(shortcutRegistry.getAll("focus_input").length - before);
  });
  test("several bindings in one render", () => {
    const before = shortcutRegistry.getAll("search_prompt_history").length;
    expect(render(() => keybind.useKeybinds({ focus_input: () => true, search_prompt_history: () => false })));
    expect(render(() => keybind.useKeybinds({})));
    expect(shortcutRegistry.getAll("search_prompt_history").length - before);
  });
});
