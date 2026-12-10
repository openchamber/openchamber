import { describe, expect, test } from "bun:test";
import { deriveTimelineActivityItems } from "@/components/session/sidebar/recent/activitySections";
const session = (id, directory) => {
  const value = { id, title: `S ${id}` };
  if (directory !== undefined)
    value.directory = directory;
  return value;
};

describe("deriveTimelineActivityItems", () => {
  test("empty", () => {
    expect(deriveTimelineActivityItems({ sessions: [], getSessionLocation: () => null, getSessionNode: () => ({}) }));
  });
  test("with and without locations", () => {
    const asked = [];
    const result = deriveTimelineActivityItems({
      sessions: [session("a", "/repo/a"), session("b", "/repo/b"), session("c"), session("d", null)],
      getSessionLocation: (id) => {
        asked.push(id);
        if (id === "a") {
          return { projectId: "p1", groupDirectory: "/group", projectLabel: "Proj", branchLabel: "main", machineName: "Box", place: "machine" };
        }
        if (id === "b")
          return { projectId: null, projectLabel: undefined };
        return null;
      },
      getSessionNode: (s) => ({ session: s, children: [] })
    });
    expect(result);
    expect(asked);
  });
});
