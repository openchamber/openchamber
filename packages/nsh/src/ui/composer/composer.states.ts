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
