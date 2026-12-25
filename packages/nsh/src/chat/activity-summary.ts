import type { PartShell } from "openchamber-native";
import { z } from "zod";

import {
  executeToolCalls,
  isExecuteTool,
  isExplorationTool,
  isFileChangeTool,
  isPatchTool,
  isQuestionTool,
  isSubagentTool,
  isTodoWriteTool,
  isWebTool,
  normalizeToolName,
  opencodeNamespaceTool,
} from "@/lib/opencode/tools";
import type { TurnChangedFile } from "@/components/chat/lib/turns/types";
import { getRelativeFilePath, normalizeFilePath, toAbsoluteFilePath } from "@/lib/path-utils";

import { translate, type I18nKey } from "../lib/i18n";

// The work a turn or a group did, as packages/ui's activityDescription reads it from the same parts:
// countActivityGroup (lib/turns/activityGroups.ts), pendingFileCount (components/activityDescription.ts)
// and summarizeLiveActivity (lib/turns/liveActivitySummary.ts). Those take whole OpenCode messages; NSH
// keeps tool calls in Rust and asks for a call's input and metadata only where these rules read them.

export type ActivityCounts = {
  explored: boolean;
  searchedWeb: boolean;
  commands: number;
  subagents: number;
  /** Changed files: distinct paths, a rename folded into its new path, plus file tools still running. */
  files: number;
  additions: number;
  deletions: number;
  /** Every changed file's lines are known, so the counts can show (React's countsComplete). */
  countsComplete: boolean;
  /** Tool calls, the uncounted ones too (React's `calls`). */
  steps: number;
};

/**
 * A tool call's state as the server sent it: `{ input, metadata }` as JSON (`Transcript.toolState`).
 * `output` reads the text of a finished call, which stays in Rust unless a row is drawn from it.
 */
export type ToolStates = { (partId: string): string | null; output?: (partId: string) => string | null | undefined };

const json = z.record(z.string(), z.json());
const stateSchema = z.object({ raw: z.string().nullish(), input: json.optional().catch(undefined), metadata: json.optional().catch(undefined) });
export type CallState = z.infer<typeof stateSchema>;

export const readToolState = (states: ToolStates, partId: string): CallState => {
  const text = states(partId);
  if (!text) return {};
  try {
    return stateSchema.catch({}).parse(JSON.parse(text));
  } catch {
    return {};
  }
};

const readCalls = new WeakMap<object, { text: string | null; state: CallState }>();

export const readCallState = (states: ToolStates, part: { id: string }): CallState => {
  const text = states(part.id);
  const known = readCalls.get(part);
  if (known?.text === text) return known.state;
  const state = readToolState(() => text, part.id);
  readCalls.set(part, { text, state });
  return state;
};

export const oncePer = <Call extends object, Result>(read: (call: Call, tool: string) => Result) => {
  const known = new WeakMap<Call, { result: Result }>();
  return (call: Call, tool: string): Result => {
    let kept = known.get(call);
    if (!kept) known.set(call, kept = { result: read(call, tool) });
    return kept.result;
  };
};

const EXPLORING = new Set(["list", "lsp", "codesearch"]);
const UNCOUNTED = new Set([
  "todoread", "plan_enter", "plan_exit", "structuredoutput", "invalid", "session_rename", "session_move", "models",
  "openchamber_memory", "openchamber_knowledge", "openchamber_usage", "openchamber_notify",
]);

const isUncounted = (tool: string): boolean => {
  const name = normalizeToolName(tool);
  const namespace = tool.trim().toLowerCase().split(".")[0];
  return isTodoWriteTool(name) || isQuestionTool(name) || UNCOUNTED.has(name) || UNCOUNTED.has(namespace)
    || UNCOUNTED.has(opencodeNamespaceTool(tool) ?? "");
};

const patchTextSchema = z.string().regex(/\S/);
const patchSchema = z.union([patchTextSchema, z.object({ patch: patchTextSchema }).transform((value) => value.patch)]);
const optionalText = z.string().trim().min(1).optional().catch(undefined);
const optionalCount = z.number().int().nonnegative().optional().catch(undefined);
const fileSchema = z.object({
  file: optionalText,
  filePath: optionalText,
  relativePath: optionalText,
  movePath: optionalText,
  type: optionalText,
  status: optionalText,
  patch: patchSchema.optional().catch(undefined),
  diff: patchSchema.optional().catch(undefined),
  additions: optionalCount,
  deletions: optionalCount,
});
const metadataSchema = z.object({
  files: z.array(fileSchema.nullable().catch(null)).optional().catch(undefined),
  filediff: fileSchema.optional().catch(undefined),
  patch: patchSchema.optional().catch(undefined),
  diff: patchSchema.optional().catch(undefined),
});
const inputSchema = z.object({ path: optionalText, filePath: optionalText, file_path: optionalText });

const changesOf = oncePer((state: CallState) => ({
  metadata: metadataSchema.safeParse(state.metadata ?? {}).data,
  input: inputSchema.safeParse(state.input ?? {}).data,
}));

function countPatch(patch: string | undefined): { additions: number; deletions: number } | undefined {
  if (!patch) return undefined;
  let additions = 0;
  let deletions = 0;
  let hasHunk = false;
  let oldRemaining = 0;
  let newRemaining = 0;
  // external: https://git-scm.com/docs/diff-format Count added and deleted hunk lines, including source lines beginning with ++ or --.
  for (const line of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunk) {
      if (oldRemaining !== 0 || newRemaining !== 0) return undefined;
      hasHunk = true;
      oldRemaining = Number(hunk[2] ?? 1);
      newRemaining = Number(hunk[4] ?? 1);
    } else if (oldRemaining > 0 || newRemaining > 0) {
      if (line.startsWith("+") && newRemaining > 0) {
        additions++;
        newRemaining--;
      } else if (line.startsWith("-") && oldRemaining > 0) {
        deletions++;
        oldRemaining--;
      } else if (line.startsWith(" ") && oldRemaining > 0 && newRemaining > 0) {
        oldRemaining--;
        newRemaining--;
      } else if (!line.startsWith("\\ No newline")) {
        return undefined;
      }
    }
  }
  return hasHunk && oldRemaining === 0 && newRemaining === 0 ? { additions, deletions } : undefined;
}

const fileCounts = oncePer((file: z.infer<typeof fileSchema>) => countPatch(file.patch ?? file.diff));

const canonicalPath = (path: string): string => {
  const absolute = normalizeFilePath(path);
  if (/^[A-Za-z]:\//.test(absolute)) return toAbsoluteFilePath(absolute.slice(0, 3), absolute.slice(3));
  if (absolute.startsWith("//")) {
    const [server, share, ...parts] = absolute.slice(2).split("/");
    return toAbsoluteFilePath(`//${server}/${share}`, parts.join("/"));
  }
  return absolute.startsWith("/") ? toAbsoluteFilePath("/", absolute.slice(1)) : absolute;
};
// external: https://learn.microsoft.com/en-us/windows/win32/fileio/naming-a-file#naming-conventions Windows drive and UNC paths compare case-insensitively.
const keyOf = (canonical: string) => (/^([A-Za-z]:\/|\/\/)/.test(canonical) ? canonical.toLowerCase() : canonical);

type FileChangeRecord = { path: string; additions: number; deletions: number; complete: boolean };
type ChangeSummary = { additions: number; deletions: number; hasCompleteDiff: boolean; files: TurnChangedFile[] };

export function summarizeChanges(tools: readonly PartShell[], states: ToolStates): ChangeSummary {
  const summary: ChangeSummary = { additions: 0, deletions: 0, hasCompleteDiff: true, files: [] };
  const changedFiles = new Map<string, FileChangeRecord>();
  for (const part of tools) {
    const tool = part.tool ?? "";
    if (part.status !== "completed" || !isFileChangeTool(tool)) continue;
    const state = readCallState(states, part);
    const { metadata, input } = changesOf(state, tool);
    if (metadata?.files?.some((file) => file === null)) summary.hasCompleteDiff = false;
    const entries = metadata?.files?.filter((file) => file !== null);
    const files = entries?.length ? entries : [metadata?.filediff ?? {}];
    let callAdditions = 0;
    let callDeletions = 0;
    const callRecords: FileChangeRecord[] = [];
    const unstattedRecords: FileChangeRecord[] = [];
    const callPaths = new Set<string>();
    for (const file of files) {
      const originalPath = file.file ?? file.filePath ?? file.relativePath
        ?? (isPatchTool(tool) ? undefined : input?.path ?? input?.filePath ?? input?.file_path);
      const path = file.movePath ?? originalPath;
      if (!path) {
        summary.hasCompleteDiff = false;
        continue;
      }
      const canonical = canonicalPath(path);
      const key = keyOf(canonical);
      if (callPaths.has(key)) continue;
      callPaths.add(key);
      const stats = fileCounts(file, tool)
        ?? (file.additions !== undefined && file.deletions !== undefined ? { additions: file.additions, deletions: file.deletions } : undefined);
      const isAddOrDelete = file.type === "add" || file.type === "delete" || file.status === "added" || file.status === "deleted";
      if (stats && stats.additions === 0 && stats.deletions === 0 && !file.movePath && !isAddOrDelete) continue;
      let record = changedFiles.get(key);
      if (file.movePath && originalPath) {
        const previousKey = keyOf(canonicalPath(originalPath));
        const previous = previousKey === key ? undefined : changedFiles.get(previousKey);
        if (previous) {
          changedFiles.delete(previousKey);
          if (record) {
            record.additions += previous.additions;
            record.deletions += previous.deletions;
            record.complete &&= previous.complete;
          } else {
            record = previous;
          }
        }
      }
      if (!record) record = { path: getRelativeFilePath(canonical, ""), additions: 0, deletions: 0, complete: true };
      else if (file.movePath) record.path = getRelativeFilePath(canonical, "");
      changedFiles.set(key, record);
      callRecords.push(record);
      if (!stats) {
        unstattedRecords.push(record);
      } else {
        record.additions += stats.additions;
        record.deletions += stats.deletions;
        callAdditions += stats.additions;
        callDeletions += stats.deletions;
      }
    }
    if (unstattedRecords.length > 0) {
      const fallback = countPatch(metadata?.patch ?? metadata?.diff);
      if (fallback) {
        callAdditions = fallback.additions;
        callDeletions = fallback.deletions;
        if (callRecords.length === 1) {
          callRecords[0].additions += fallback.additions;
          callRecords[0].deletions += fallback.deletions;
        } else {
          for (const record of unstattedRecords) record.complete = false;
        }
      } else {
        summary.hasCompleteDiff = false;
        for (const record of unstattedRecords) record.complete = false;
      }
    }
    summary.additions += callAdditions;
    summary.deletions += callDeletions;
  }
  summary.files = Array.from(changedFiles.values(), ({ path, additions, deletions, complete }) => (
    complete ? { file: path, additions, deletions } : { file: path }
  ));
  return summary;
}

// React's pendingFileCount: file tools not settled yet, by the path they name (the call when none).
function pendingFileCount(tools: readonly PartShell[], changed: readonly string[], states: ToolStates): number {
  const targets = new Set<string>();
  for (const part of tools) {
    if (!isFileChangeTool(part.tool ?? "") || part.status === "completed" || part.status === "error") continue;
    const input = readCallState(states, part).input ?? {};
    const path = [input.filePath, input.path, input.file_path].find((value) => typeof value === "string");
    if (typeof path !== "string") targets.add(part.id);
    else if (!changed.some((file) => file.endsWith(path) || path.endsWith(file))) targets.add(path);
  }
  return targets.size;
}

export function summarizeActivity(parts: readonly PartShell[], states: ToolStates): ActivityCounts {
  const tools = parts.filter((part) => part.kind === "tool");
  const counts = { commands: 0, subagents: 0, explored: false, searchedWeb: false };
  for (const part of tools) {
    const tool = part.tool ?? "";
    const name = normalizeToolName(tool);
    if (isFileChangeTool(name) || isUncounted(tool)) continue;
    const scriptCalls = isExecuteTool(name) && part.status !== "pending" ? executeToolCalls(readCallState(states, part).metadata) : [];
    if (scriptCalls.length > 0 && scriptCalls.every((call) => isUncounted(call.tool))) continue;
    if (isSubagentTool(name)) counts.subagents += 1;
    else if (isWebTool(name)) counts.searchedWeb = true;
    else if (isExplorationTool(name) || EXPLORING.has(name)) counts.explored = true;
    else counts.commands += 1;
  }
  const changes = summarizeChanges(tools, states);
  const pending = pendingFileCount(tools, changes.files.map(({ file }) => file), states);
  return {
    ...counts,
    files: changes.files.length + pending,
    additions: changes.additions,
    deletions: changes.deletions,
    countsComplete: pending === 0 && changes.hasCompleteDiff,
    steps: tools.length,
  };
}

export type ActivityPhrase = { id: "commands" | "subagents" | "explored" | "researched" | "steps"; key: I18nKey; count: number | null; text: string };

// React's activityDescription labels, in its order: commands, subagents, explored, web; steps when nothing else names the work.
export function activityPhrases(summary: ActivityCounts): ActivityPhrase[] {
  const { commands, subagents, steps } = summary;
  const phrases: ActivityPhrase[] = [];
  const add = (id: ActivityPhrase["id"], key: I18nKey, count: number | null) => {
    phrases.push({ id, key, count, text: translate(key, count === null ? undefined : { count }) });
  };
  if (commands > 0) add("commands", commands === 1 ? "chat.liveActivity.ranCommand" : "chat.liveActivity.ranCommands", commands);
  if (subagents > 0) add("subagents", subagents === 1 ? "chat.liveActivity.usedSubagent" : "chat.liveActivity.usedSubagents", subagents);
  if (summary.explored) add("explored", "chat.liveActivity.explored", null);
  if (summary.searchedWeb) add("researched", "chat.liveActivity.researched", null);
  if (phrases.length === 0 && steps > 0 && summary.files === 0) add("steps", steps === 1 ? "chat.activityGroup.step" : "chat.activityGroup.steps", steps);
  return phrases;
}

export const activityLabels = (summary: ActivityCounts): string[] => activityPhrases(summary).map((phrase) => phrase.text);

// React's TurnFoldView: "Working…" while live, "Worked ·" with the description once settled, "Thinking" when nothing describes the work.
export function foldTitle(summary: ActivityCounts, live: boolean): "working" | "worked" | "thinking" {
  if (live) return "working";
  return summary.files > 0 || activityLabels(summary).length > 0 ? "worked" : "thinking";
}
