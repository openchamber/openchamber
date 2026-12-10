import { expect, test } from "bun:test";
import { spaceProjectDirectoryIn, useSpacesStore } from "@/lib/spaces/spaces-state";

test("a space mark supersedes its journey project, then a runtime switch clears both", () => {
  const id = "abcdef123456";
  const directory = `/spaces/${id}/work`;
  const state = useSpacesStore.getState();
  const project = () => spaceProjectDirectoryIn(useSpacesStore.getState(), directory);
  state.applyJourney([{ id, projectDirectory: "/journey" }], 0);
  expect(project()).toBe("/journey");
  state.applyMarks([{ id, name: "test", state: "complete", directory, projectDirectory: "/mark" }]);
  expect(project()).toBe("/mark");
  state.resetForRuntimeSwitch();
  expect(project()).toBe(null);
});
