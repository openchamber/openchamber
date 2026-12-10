import { describe, expect, test } from "bun:test";
import {
  draftSpaceTarget,
  forgetSpaceCreationRequest,
  isSpaceCreationRequest,
  noteSpaceCreationRequest,
  panelContentDirectory,
  resetSpaceCreationRequests,
  spaceOfCreationRequest
} from "@/lib/spaces/space-creation-requests";
const journey = (entries) => new Map(entries);

describe("creation request registry", () => {
  test("note, query, forget", () => {
    resetSpaceCreationRequests();
    expect([isSpaceCreationRequest("r1"), spaceOfCreationRequest("r1")]);
    noteSpaceCreationRequest("r1", "space-a");
    noteSpaceCreationRequest("r2", "space-b");
    expect([isSpaceCreationRequest("r1"), spaceOfCreationRequest("r1"), spaceOfCreationRequest("r2")]);
    noteSpaceCreationRequest("r1", "space-c");
    expect(spaceOfCreationRequest("r1"));
    forgetSpaceCreationRequest("r1");
    expect([isSpaceCreationRequest("r1"), spaceOfCreationRequest("r1"), isSpaceCreationRequest("r2")]);
    forgetSpaceCreationRequest("missing");
    resetSpaceCreationRequests();
    expect([isSpaceCreationRequest("r2"), spaceOfCreationRequest("r2")]);
  });
  test("empty and missing request ids", () => {
    resetSpaceCreationRequests();
    noteSpaceCreationRequest("", "space-empty");
    expect([
      isSpaceCreationRequest(""),
      isSpaceCreationRequest(null),
      isSpaceCreationRequest(undefined),
      spaceOfCreationRequest(""),
      spaceOfCreationRequest(null),
      spaceOfCreationRequest(undefined)
    ]);
    resetSpaceCreationRequests();
  });
});

describe("draftSpaceTarget", () => {
  test("unknown request", () => {
    resetSpaceCreationRequests();
    expect([draftSpaceTarget("r", null), draftSpaceTarget(null, journey([])), draftSpaceTarget(undefined, null)]);
  });
  test("known request states", () => {
    resetSpaceCreationRequests();
    noteSpaceCreationRequest("r", "s");
    expect([
      draftSpaceTarget("r", null),
      draftSpaceTarget("r", journey([])),
      draftSpaceTarget("r", journey([["s", { state: "running", directory: "/space/s" }]])),
      draftSpaceTarget("r", journey([["s", { state: "running", directory: "" }]])),
      draftSpaceTarget("r", journey([["s", { state: "starting", directory: "/space/s" }]])),
      draftSpaceTarget("r", journey([["other", { state: "running", directory: "/space/o" }]]))
    ]);
    resetSpaceCreationRequests();
  });
});

describe("panelContentDirectory", () => {
  test("draft space wins", () => {
    expect([
      panelContentDirectory({ kind: "ready", directory: "/space" }, "/own"),
      panelContentDirectory({ kind: "preparing" }, "/own")
    ]);
  });
  test("own directory", () => {
    expect([
      panelContentDirectory(null, "/own"),
      panelContentDirectory(null, ""),
      panelContentDirectory(null, null),
      panelContentDirectory(null, undefined)
    ]);
  });
});
