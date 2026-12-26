import { expect, open, test } from "nsh/test";

import { isRunnableLanguage } from "@/lib/opencode/reply-command";

import { RUNNABLE_FENCES } from "../../src/chat/part-text";

test("only shell code blocks get the run buttons and their output", async () => {
  const app = await open("./code-block-slots-app.tsx", { platform: "macos", width: 700, height: 800 });
  await app.waitFor("text:run code 0");
  expect(app.texts().filter((text) => /^(run|below) /.test(text)).sort()).toEqual(["below code 0", "below code 2", "run code 0", "run code 2"]);
});

const COMMAND_LANGUAGES = [
  "ash", "bash", "bat", "batch", "cmd", "command", "console", "csh", "dash", "fish", "ksh", "nu", "nushell", "posix", "powershell", "ps1", "pwsh",
  "sh", "shell", "shell-session", "shellscript", "shellsession", "tcsh", "terminal", "xonsh", "zsh",
];

test("the languages that get the buttons are those a reply's command can run in", () => {
  expect(COMMAND_LANGUAGES.filter(isRunnableLanguage)).toEqual(RUNNABLE_FENCES);
});
