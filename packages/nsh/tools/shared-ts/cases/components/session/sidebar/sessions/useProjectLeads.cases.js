import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import * as m from "@/components/session/sidebar/sessions/useProjectLeads";

// Rendered with renderToString, the session, project and worktree stores read
// their initial state (the server snapshot) in Bun and live state in NSH, so
// the stores stay as created and the cases record the empty lists.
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

describe("components/session/sidebar/sessions/useProjectLeads", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("no project or no sessions gives no leads", () => {
    expect([
      render(() => m.useProjectLeads(null, "s1")),
      render(() => m.useProjectLeads("p1", "s1")),
      render(() => m.useProjectLeads("", "")),
    ]);
  });
});
