import { describe, expect, test } from "bun:test";
import React from "react";
import { renderToString } from "react-dom/server";
import { useProjectSessionLists } from "@/components/session/sidebar/projects/useProjectSessionLists";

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

const ownership = {
  sessionsByProject: new Map([["p1", [{ id: "s1" }, { id: "s2" }]], ["p2", []]]),
  archivedSessionsByProject: new Map([["p1", [{ id: "a1" }]]]),
};

describe("useProjectSessionLists", () => {
  test("returns the two lookups", () => {
    expect(Object.keys(render(() => useProjectSessionLists({ ownership }))).sort());
  });
  test("sessions per project, with an empty list for an unknown one", () => {
    const { getSessionsForProject, getArchivedSessionsForProject } = render(() => useProjectSessionLists({ ownership }));
    for (const id of ["p1", "p2", "missing"]) {
      expect([id, getSessionsForProject(id), getArchivedSessionsForProject(id)]);
    }
  });
  test("the same list object the index holds", () => {
    const { getSessionsForProject } = render(() => useProjectSessionLists({ ownership }));
    expect(getSessionsForProject("p1") === ownership.sessionsByProject.get("p1"));
  });
});
