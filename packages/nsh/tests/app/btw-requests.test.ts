import { describe, expect, test } from "nsh/test";

import { permissionRequestOf } from "../../src/app/btw/btw-requests";

describe("the fork's permission requests in the btw panel", () => {
  test("a native request becomes the card's request, with its details parsed", () => {
    expect(permissionRequestOf({
      id: "per_1", session: "ses_fork", action: "bash", resources: ["git status"], save: ["git *"],
      metadata: "{\"command\":\"git status\"}", message: "Run it?", responding: false,
    })).toEqual({
      id: "per_1", sessionID: "ses_fork", action: "bash", resources: ["git status"], save: ["git *"],
      metadata: { command: "git status" }, message: "Run it?",
    });
  });

  test("details that are not a JSON object are left out rather than guessed", () => {
    expect(permissionRequestOf({
      id: "per_2", session: "ses_fork", action: "read", resources: [], save: [], metadata: "[1, 2]", message: null, responding: false,
    })).toEqual({ id: "per_2", sessionID: "ses_fork", action: "read", resources: [] });
  });
});
