import type { Trigger } from "./triggers";

export type Suggestion = {
  key: string;
  label: string;
  detail?: string;
  insert: string;
  kind: "file" | "folder" | "command";
};

export type CommandEntry = { name: string; description: string };

export const MAX_SUGGESTIONS = 8;

function fileScore(path: string, query: string): number {
  if (query === "") return 1;
  const lower = path.toLowerCase();
  const slash = lower.lastIndexOf("/", lower.length - 2);
  const base = lower.slice(slash + 1);
  if (base.startsWith(query)) return 4;
  if (base.includes(query)) return 3;
  if (lower.startsWith(query)) return 2;
  return lower.includes(query) ? 1 : 0;
}

export function fileSuggestions(paths: readonly string[], query: string): Suggestion[] {
  const needle = query.toLowerCase();
  const scored: { path: string; score: number }[] = [];
  for (const path of paths) {
    const score = fileScore(path, needle);
    if (score > 0) scored.push({ path, score });
  }
  scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path));
  return scored.slice(0, MAX_SUGGESTIONS).map(({ path }) => {
    const folder = path.endsWith("/");
    const trimmed = folder ? path.slice(0, -1) : path;
    const slash = trimmed.lastIndexOf("/");
    return {
      key: path,
      label: trimmed.slice(slash + 1) + (folder ? "/" : ""),
      detail: slash === -1 ? undefined : trimmed.slice(0, slash),
      insert: `@${path}`,
      kind: folder ? "folder" : "file",
    };
  });
}

export function commandSuggestions(commands: readonly CommandEntry[], query: string): Suggestion[] {
  const needle = query.toLowerCase();
  const starts = commands.filter((c) => c.name.toLowerCase().startsWith(needle));
  const contains = commands.filter((c) => !c.name.toLowerCase().startsWith(needle) && c.name.toLowerCase().includes(needle));
  return [...starts, ...contains].slice(0, MAX_SUGGESTIONS).map((command) => ({
    key: command.name,
    label: `/${command.name}`,
    detail: command.description,
    insert: `/${command.name}`,
    kind: "command",
  }));
}

export function suggestionsFor(
  trigger: Trigger | null,
  sources: { files: readonly string[]; commands: readonly CommandEntry[] },
): Suggestion[] {
  if (!trigger) return [];
  return trigger.kind === "command"
    ? commandSuggestions(sources.commands, trigger.query)
    : fileSuggestions(sources.files, trigger.query);
}
