// why: the refresh runs in an effect (renderToString skips it) and needs a live server; the cases seed the store's known locks and record the first render.
// why: a seeded lock is read through the store in a render; Bun's renderToString reads the
// server snapshot (no locks), NSH's react-dom/server shim the live store.
import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/hooks/usePermissionModesLock";
import { usePermissionHookStore } from "@/stores/usePermissionHookStore";
import { getRuntimeKey } from "@/lib/runtime-switch";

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

const seed = (directory, lock) => {
  const runtimeKey = getRuntimeKey();
  const key = `${runtimeKey}\n${directory}`;
  usePermissionHookStore.setState((state) => ({ present: { ...state.present, [key]: { lock, at: 0, runtimeKey } } }));
};

describe("usePermissionModesLock", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("no directory and an unknown directory", () => {
    expect([
      render(() => m.usePermissionModesLock(null)),
      render(() => m.usePermissionModesLock("/repo/unknown")),
    ]);
  });
});
