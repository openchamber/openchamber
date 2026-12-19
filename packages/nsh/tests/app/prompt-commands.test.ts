import { expect, test } from "nsh/test";

import { buildCommandVariables } from "@/components/chat/composer/submit/slashCommands";

import { promptCommandOf } from "../../src/app/composer/prompt-commands";

test("a magic prompt command is read with its argument, other text and skills are not", () => {
  expect(promptCommandOf("/summary the retry bug", true)?.argument).toBe("the retry bug");
  expect(promptCommandOf("/summary", true)?.command.name).toBe("summary");
  expect(promptCommandOf("look at /summary", true)).toBeNull();
  expect(promptCommandOf("/no-such-command", true)).toBeNull();
});

test("a command that needs a session is plain text in a new chat", () => {
  expect(promptCommandOf("/summary", false)).toBeNull();
});

test("/catch-up asks about the chat it is sent in, and about the project only from a new chat", () => {
  const found = promptCommandOf("/catch-up", true);
  const request = (sessionId: string | null) => found && buildCommandVariables(found.command, "", sessionId).visible.request;
  expect(String(request("ses_1"))).toContain("this task");
  expect(String(request(null))).toContain("this project's In work sessions");
});
