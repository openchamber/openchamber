import { Emoji } from "openchamber-native";

import type { Trigger } from "./triggers";

export type SuggestionKind = "file" | "folder" | "command" | "skill" | "snippet" | "agent" | "session" | "emoji";

export type Suggestion = {
  key: string;
  label: string;
  detail?: string;
  insert: string;
  kind: SuggestionKind;
  confirms?: string;
  session?: SessionEntry;
};

export type CommandEntry = { name: string; description: string };
export type NamedEntry = { name: string; description?: string };
export type SessionEntry = { id: string; title: string };

export type SuggestionSources = {
  files: readonly string[];
  commands: readonly CommandEntry[];
  skills: readonly NamedEntry[];
  snippets: readonly NamedEntry[];
  agents: readonly NamedEntry[];
  sessions: readonly SessionEntry[];
};

export const MAX_SUGGESTIONS = 8;
const MAX_SESSIONS = 5;

export const sessionLink = (id: string) => `openchamber://session/${id}`;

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

function fileSuggestions(paths: readonly string[], query: string, limit: number): Suggestion[] {
  const needle = query.toLowerCase();
  const scored: { path: string; score: number }[] = [];
  for (const path of paths) {
    const score = fileScore(path, needle);
    if (score > 0) scored.push({ path, score });
  }
  scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length || a.path.localeCompare(b.path));
  return scored.slice(0, limit).map(({ path }) => {
    const folder = path.endsWith("/");
    const trimmed = folder ? path.slice(0, -1) : path;
    const slash = trimmed.lastIndexOf("/");
    return {
      key: path,
      label: trimmed.slice(slash + 1) + (folder ? "/" : ""),
      detail: slash === -1 ? undefined : trimmed.slice(0, slash),
      insert: `@${path}`,
      kind: folder ? "folder" : "file",
      confirms: path,
    };
  });
}

function byName<T extends { name: string }>(entries: readonly T[], query: string): T[] {
  const needle = query.toLowerCase();
  const starts = entries.filter((e) => e.name.toLowerCase().startsWith(needle));
  const contains = entries.filter((e) => !e.name.toLowerCase().startsWith(needle) && e.name.toLowerCase().includes(needle));
  return [...starts, ...contains];
}

function mentionSuggestions(sources: SuggestionSources, query: string): Suggestion[] {
  const agents: Suggestion[] = byName(sources.agents, query).map((agent) => ({
    key: `agent:${agent.name}`,
    label: agent.name,
    detail: agent.description,
    insert: `@${agent.name}`,
    kind: "agent",
    confirms: agent.name.toLowerCase(),
  }));
  const needle = query.toLowerCase();
  const sessions: Suggestion[] =
    needle.length === 0
      ? []
      : sources.sessions
          .filter((s) => s.title.toLowerCase().includes(needle))
          .slice(0, MAX_SESSIONS)
          .map((session) => ({
            key: `session:${session.id}`,
            label: session.title,
            detail: "Session",
            insert: sessionLink(session.id),
            kind: "session",
            session,
          }));
  const files = fileSuggestions(sources.files, query, MAX_SUGGESTIONS);
  return [...agents, ...files, ...sessions].slice(0, MAX_SUGGESTIONS);
}

export function suggestionsFor(trigger: Trigger | null, sources: SuggestionSources): Suggestion[] {
  if (!trigger) return [];
  switch (trigger.kind) {
    case "command":
      return byName(sources.commands, trigger.query)
        .slice(0, MAX_SUGGESTIONS)
        .map((command) => ({
          key: command.name,
          label: `/${command.name}`,
          detail: command.description,
          insert: `/${command.name}`,
          kind: "command",
        }));
    case "skill":
      return byName(sources.skills, trigger.query)
        .slice(0, MAX_SUGGESTIONS)
        .map((skill) => ({
          key: `skill:${skill.name}`,
          label: skill.name,
          detail: skill.description,
          insert: `$${skill.name}`,
          kind: "skill",
        }));
    case "snippet":
      return byName(sources.snippets, trigger.query)
        .slice(0, MAX_SUGGESTIONS)
        .map((snippet) => ({
          key: `snippet:${snippet.name}`,
          label: `#${snippet.name}`,
          detail: snippet.description,
          insert: `#${snippet.name}`,
          kind: "snippet",
        }));
    case "emoji":
      return Emoji.search(trigger.query, MAX_SUGGESTIONS).map((match) => ({
        key: `emoji:${match.emoji}`,
        label: `${match.emoji}  :${match.name}:`,
        insert: match.emoji,
        kind: "emoji",
      }));
    case "mention":
      return mentionSuggestions(sources, trigger.query);
  }
}
