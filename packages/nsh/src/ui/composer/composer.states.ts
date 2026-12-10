import type { CommandEntry } from "./suggestions";

export const fixtureFiles: readonly string[] = [
  "src/api/retry.ts",
  "src/api/retry.test.ts",
  "src/api/client.ts",
  "src/api/",
  "src/ui/Composer.tsx",
  "src/ui/Transcript.tsx",
  "README.md",
  "package.json",
  "docs/retries.md",
  "docs/",
];

export const fixtureCommands: readonly CommandEntry[] = [
  { name: "init", description: "Create or update AGENTS.md" },
  { name: "review", description: "Review the working tree" },
  { name: "compact", description: "Summarize the session" },
  { name: "undo", description: "Undo the last turn" },
  { name: "redo", description: "Redo the undone turn" },
  { name: "share", description: "Share the session" },
];

export const transcriptLines: readonly string[] = [
  "Так, виправ у retry.ts.",
  "Готово. withRetry тепер зупиняється, щойно запит скасовано, і пауза між повторами переривається разом з ним.",
  "src/api/retry.ts (+12 −2): кидаємо AbortError далі, sleep слухає сигнал, backoff з розкидом.",
];

export const fixtureSkills = [
  { name: "openchamber-extensions", description: "Build an extension for OpenChamber" },
  { name: "release-notes", description: "Write the release notes" },
];

export const fixtureSnippets = [
  { name: "review", description: "Review the working tree and list risks" },
  { name: "tests", description: "Add the tests this change needs" },
];

export const fixtureAgents = [
  { name: "build", description: "The default agent" },
  { name: "plan", description: "Plans without changing files" },
];

export const fixtureSessions = [
  { id: "ses_retryfix01", title: "Retry fix" },
  { id: "ses_cachelayer2", title: "Cache layer cleanup" },
];

export const fixtureHistory = ["First prompt in history", "Second prompt in history"];
