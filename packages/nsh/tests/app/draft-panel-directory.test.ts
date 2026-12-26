import { expect, test } from "nsh/test";

import { draftPanelDirectory } from "../../src/app/draft/panel-directory";

test("Git and the terminal of a new chat open in the chat's folder, never in the open project", () => {
  expect(draftPanelDirectory({ target: "chat", directoryOverride: null }, "/chats", "/project")).toBe("/chats");
  expect(draftPanelDirectory({ target: "chat", directoryOverride: null }, null, "/project")).toBe(null);
  expect(draftPanelDirectory({ target: "project", directoryOverride: null }, "/chats", "/project")).toBe("/project");
  expect(draftPanelDirectory({ target: "project", directoryOverride: "/other" }, "/chats", "/project")).toBe("/other");
});
