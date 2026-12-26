import { Text, View } from "nsh";
import { z } from "zod";

import type { JsonValue } from "@/lib/opencode/model";
import type { WebSearchOutput } from "@/lib/opencode/websearch";
import { carriesFileDiffs, isFileChangeTool } from "@/lib/opencode/tools";
import { detectToolOutputLanguage, formatToolInput } from "@/lib/toolHelpers";
import { cx } from "./class-names";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { WebSearchResults } from "./web-search-results";

export type ToolMetadata = Readonly<Record<string, JsonValue>>;

export type ToolInput = Readonly<Record<string, JsonValue>>;

export type ToolRenderOptions = { unstyled?: boolean; testID?: string };

export type WebSearchRenderOptions = ToolRenderOptions & { parsed?: WebSearchOutput | null };

const cleanOutput = (output: string) => {
  const cleaned = output.replace(/^<file>\s*\n?/, "").replace(/\n?<\/file>\s*$/, "");
  return cleaned.replace(/^\s*\d{5}\|\s?/gm, "").trim();
};

const textValue = z.string();
const scalarValue = z.union([z.number(), z.boolean(), z.bigint()]);

export const coerceToText = (value: JsonValue | undefined, fallback = ""): string => {
  const text = textValue.safeParse(value);
  if (text.success) return text.data;
  if (value === null || value === undefined) return fallback;
  const scalar = scalarValue.safeParse(value);
  if (scalar.success) return String(scalar.data);
  try {
    return JSON.stringify(value);
  } catch {
    return fallback;
  }
};

export const TOOL_OUTPUT_MAX_CHARS = 512 * 1024;

export const capToolOutputText = (output: string, maxChars: number = TOOL_OUTPUT_MAX_CHARS): string => {
  if (!textValue.safeParse(output).success || output.length <= maxChars) return output;
  const omitted = output.length - maxChars;
  const notice = `\n\n… [output truncated: ${omitted} more characters not shown to prevent the renderer from running out of memory]`;
  return output.slice(0, maxChars) + notice;
};

const hasLspDiagnostics = (output: string): boolean => {
  if (!output) return false;
  return output.includes("<diagnostics")
    || output.includes("<file_diagnostics>")
    || output.includes("LSP errors detected")
    || output.includes("This file has errors");
};

const stripLspDiagnostics = (output: string): string => {
  if (!output) return "";
  return output
    .replace(/\n{0,2}LSP errors detected[\s\S]*?<diagnostics[^>]*>[\s\S]*?<\/diagnostics>/g, "")
    .replace(/\n{0,2}This file has errors[\s\S]*?<\/file_diagnostics>/g, "")
    .replace(/<diagnostics[^>]*>[\s\S]*?<\/diagnostics>/g, "")
    .replace(/<file_diagnostics>[\s\S]*?<\/file_diagnostics>/g, "")
    .trim();
};

const formatInputForDisplay = (input: ToolInput, toolName?: string) => formatToolInput({ ...input }, toolName || "");

const patchHolder = z.object({ patch: z.string() });
const diffHolder = z.object({ diff: z.string() });
const fileList = z.object({ files: z.array(z.json()) });

const nonEmpty = (text: string): string | undefined => {
  const trimmed = text.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const getPatchText = (value: JsonValue | undefined): string | undefined => {
  const text = textValue.safeParse(value);
  if (text.success) return nonEmpty(text.data);
  const holder = patchHolder.safeParse(value);
  return holder.success ? nonEmpty(holder.data.patch) : undefined;
};

const getToolMetadataPatch = (metadata?: ToolMetadata): string | undefined => {
  if (!metadata) return undefined;
  const topLevelPatch = getPatchText(metadata.patch) ?? getPatchText(metadata.diff);
  if (topLevelPatch) return topLevelPatch;
  const files = fileList.safeParse(metadata);
  for (const file of files.success ? files.data.files : []) {
    const patch = patchHolder.safeParse(file);
    const diff = diffHolder.safeParse(file);
    const text = (patch.success ? nonEmpty(patch.data.patch) : undefined) ?? (diff.success ? nonEmpty(diff.data.diff) : undefined);
    if (text) return text;
  }
  return undefined;
};

export type ParsedJsonOutput = { data: JsonValue; isJson: boolean };

export const tryParseJsonOutput = (output: string): ParsedJsonOutput => {
  if (!output) return { data: null, isJson: false };
  const trimmed = output.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return { data: null, isJson: false };
  if (!trimmed.endsWith("}") && !trimmed.endsWith("]")) return { data: null, isJson: false };
  if (trimmed.length < 2) return { data: null, isJson: false };
  try {
    const parsed: JsonValue = JSON.parse(trimmed);
    return parsed === null ? { data: null, isJson: false } : { data: parsed, isJson: true };
  } catch {
    return { data: null, isJson: false };
  }
};

const TEXT_BLOCK_UNWRAP_PASSES = 4;
const textBlockSchema = z.object({ type: z.literal("text"), text: z.string() });
type TextBlock = z.infer<typeof textBlockSchema>;

const parseTextBlocks = (value: JsonValue): TextBlock[] | null => {
  const blocks = Array.isArray(value) ? value : [value];
  if (blocks.length === 0) return null;
  const parsed: TextBlock[] = [];
  for (const block of blocks) {
    const result = textBlockSchema.safeParse(block);
    if (!result.success) return null;
    parsed.push(result.data);
  }
  return parsed;
};

const looksLikeJsonContainer = (text: string): boolean => {
  const trimmed = text.trim();
  return (trimmed.startsWith("[") && trimmed.endsWith("]")) || (trimmed.startsWith("{") && trimmed.endsWith("}"));
};

export const unwrapTextBlocks = (data: JsonValue): string | null => {
  let blocks = parseTextBlocks(data);
  if (!blocks) return null;
  let text = "";
  for (let pass = 0; pass < TEXT_BLOCK_UNWRAP_PASSES; pass++) {
    let joined = "";
    for (const block of blocks) joined += (joined ? "\n" : "") + block.text;
    text = joined;
    if (!looksLikeJsonContainer(joined)) break;
    let parsed: JsonValue;
    try {
      parsed = JSON.parse(joined);
    } catch {
      break;
    }
    const inner = parseTextBlocks(parsed);
    if (!inner) break;
    blocks = inner;
  }
  return text;
};

export const formatEditOutput = (output: string, toolName: string, metadata?: ToolMetadata): string => {
  let cleaned = cleanOutput(output);
  if (isFileChangeTool(toolName) && hasLspDiagnostics(cleaned)) cleaned = stripLspDiagnostics(cleaned);
  if (carriesFileDiffs(toolName) && cleaned.trim().length === 0) {
    const diff = getToolMetadataPatch(metadata);
    if (diff) return diff;
  }
  return cleaned;
};

type ParsedReadOutputLine = { text: string; lineNumber: number | null; isInfo: boolean };

type ParsedReadToolOutput = { type: "file" | "directory" | "unknown"; lines: ParsedReadOutputLine[] };

const READ_TYPES = { file: "file", directory: "directory" } as const;

const isTruncationInfoLine = (text: string): boolean => /\(\s*File has more lines\..*offset.*\)/i.test(text.trim());

export const parseReadToolOutput = (output: string): ParsedReadToolOutput => {
  const typeName = output.match(/<type>(file|directory)<\/type>/i)?.[1]?.toLowerCase();
  const detectedType: ParsedReadToolOutput["type"] = typeName === READ_TYPES.file || typeName === READ_TYPES.directory ? typeName : "unknown";
  const rawContent = output.match(/<content>([\s\S]*?)<\/content>/i)?.[1] ?? output;
  const rawLines = rawContent.replace(/\r\n/g, "\n").split("\n");

  const parsedLines = rawLines.map((line): ParsedReadOutputLine => {
    const trimmed = line.trim();
    const isInfo = (trimmed.startsWith("(") && trimmed.endsWith(")")) || isTruncationInfoLine(trimmed);
    if (detectedType !== "directory") {
      const numberedMatch = line.match(/^(\d+):\s?(.*)$/);
      if (numberedMatch) {
        const numberedText = numberedMatch[2];
        const numberedTrimmed = numberedText.trim();
        const numberedIsInfo = (numberedTrimmed.startsWith("(") && numberedTrimmed.endsWith(")")) || isTruncationInfoLine(numberedTrimmed);
        return { lineNumber: numberedIsInfo ? null : Number(numberedMatch[1]), text: numberedText, isInfo: numberedIsInfo };
      }
    }
    return { lineNumber: null, text: line, isInfo };
  });

  const lines = parsedLines.filter((line, index, all) => {
    if (line.text.trim().length > 0) return true;
    const adjacentToInfo = Boolean(all[index - 1]?.isInfo || all[index + 1]?.isInfo);
    return !(adjacentToInfo && line.lineNumber !== null);
  });

  return { type: detectedType, lines };
};

const POPUP_TEXT = "text-[12px] leading-[22px]";
const LINE_TEXT = (isMobile: boolean) => (isMobile ? "text-[12px] leading-[17px]" : POPUP_TEXT);
const DOT = "h-1.5 w-1.5 shrink-0 rounded-full bg-status-info opacity-60";
const frameClass = (options: ToolRenderOptions | undefined, padding: string) =>
  cx("w-full min-w-0", options?.unstyled ? null : `${padding} rounded-xl bg-oc-tile`);
const id = (options: ToolRenderOptions | undefined, name: string) => (options?.testID ? `${options.testID}-${name}` : undefined);

export const renderGrepOutput = (output: string, isMobile: boolean, options?: ToolRenderOptions) => {
  const lines = output.trim().split("\n").filter(Boolean);
  if (lines.length === 0) return null;
  const fileGroups = new Map<string, Array<{ lineNum: string; content: string }>>();
  for (const line of lines) {
    const match = line.match(/^(.+?):(\d+):(.*)$/) || line.match(/^(.+?):(.*)$/);
    if (!match) continue;
    const [, filepath, lineNumOrContent, content] = match;
    const lineNum = content !== undefined ? lineNumOrContent : "";
    const actualContent = content !== undefined ? content : lineNumOrContent;
    const group = fileGroups.get(filepath) ?? [];
    group.push({ lineNum, content: actualContent });
    fileGroups.set(filepath, group);
  }
  return (
    <View testID={options?.testID} class={cx("gap-2", frameClass(options, "p-3"))}>
      <Text testID={id(options, "summary")} class="text-[12.5px] leading-[18px] text-muted-foreground">
        {`Found ${lines.length} match${lines.length !== 1 ? "es" : ""}`}
      </Text>
      {[...fileGroups].map(([filepath, matches], fileIndex) => (
        <View testID={id(options, `file-${fileIndex}`)} class="gap-1">
          <Text testID={id(options, `file-${fileIndex}-path`)} class={cx("font-medium text-muted-foreground", LINE_TEXT(isMobile))}>{filepath}</Text>
          <View class="gap-1 ps-4">
            {matches.map((match, matchIndex) => (!match.lineNum && !match.content ? null : (
              <View testID={id(options, `file-${fileIndex}-match-${matchIndex}`)} class="min-w-0 flex-row items-start gap-2">
                <View class={cx(DOT, "mt-1.5")} />
                <View class="min-w-0 flex-1 flex-row gap-2">
                  {match.lineNum ? (
                    <Text class={cx("whitespace-nowrap font-mono text-muted-foreground", LINE_TEXT(isMobile))}>{`Line ${match.lineNum}:`}</Text>
                  ) : null}
                  <Text class={cx("min-w-0 flex-1 font-mono text-foreground", LINE_TEXT(isMobile))}>{match.content.replace(/\s+/g, " ").trim() || " "}</Text>
                </View>
              </View>
            )))}
          </View>
        </View>
      ))}
    </View>
  );
};

const rowsOf = (items: readonly string[], columns: number): string[][] => {
  const rows: string[][] = [];
  for (let at = 0; at < items.length; at += columns) rows.push(items.slice(at, at + columns));
  return rows;
};

export const renderGlobOutput = (output: string, isMobile: boolean, options?: ToolRenderOptions) => {
  const paths = output.trim().split("\n").filter(Boolean);
  if (paths.length === 0) return null;
  const groups = new Map<string, string[]>();
  for (const path of paths) {
    const lastSlash = path.lastIndexOf("/");
    const dir = lastSlash > 0 ? path.substring(0, lastSlash) : "/";
    const filename = lastSlash >= 0 ? path.substring(lastSlash + 1) : path;
    groups.set(dir, [...(groups.get(dir) ?? []), filename]);
  }
  const sortedDirs = [...groups.keys()].sort();
  return (
    <View testID={options?.testID} class={cx("gap-2", frameClass(options, "p-3"))}>
      <Text testID={id(options, "summary")} class="text-[12.5px] leading-[18px] text-muted-foreground">
        {`Found ${paths.length} file${paths.length !== 1 ? "s" : ""}`}
      </Text>
      {sortedDirs.map((dir, dirIndex) => (
        <View testID={id(options, `dir-${dirIndex}`)} class="gap-1">
          <Text testID={id(options, `dir-${dirIndex}-path`)} class={cx("font-medium text-muted-foreground", LINE_TEXT(isMobile))}>{`${dir}/`}</Text>
          <View class="gap-1 ps-4">
            {rowsOf([...(groups.get(dir) ?? [])].sort(), isMobile ? 1 : 2).map((row, rowIndex) => (
              <View class="flex-row gap-1">
                {row.map((filename, cellIndex) => (
                  <View
                    testID={id(options, `dir-${dirIndex}-file-${rowIndex * (isMobile ? 1 : 2) + cellIndex}`)}
                    class="min-w-0 flex-1 basis-0 flex-row items-center gap-2"
                  >
                    <View class={DOT} />
                    <Text class={cx("min-w-0 shrink truncate font-mono text-foreground", LINE_TEXT(isMobile))}>{filename}</Text>
                  </View>
                ))}
                {row.length < (isMobile ? 1 : 2) ? <View class="min-w-0 flex-1 basis-0" /> : null}
              </View>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
};

export const renderWebSearchOutput = (output: string, options?: WebSearchRenderOptions) => {
  const parsed = options?.parsed ?? null;
  if (parsed) {
    return (
      <View testID={options?.testID} class={frameClass(options, "p-2")}>
        <WebSearchResults output={parsed} providerId={null} />
      </View>
    );
  }
  return (
    <View testID={options?.testID} class={cx("max-w-none", POPUP_TEXT, frameClass(options, "p-3"))}>
      <SimpleMarkdownRenderer content={output} singleTilde={false} variant="tool" />
    </View>
  );
};

type DiffLineType = "context" | "added" | "removed";

type UnifiedDiffLine = { type: DiffLineType; lineNumber: number | null; content: string };

type UnifiedDiffHunk = { file: string; oldStart: number; newStart: number; lines: UnifiedDiffLine[] };

export const parseDiffToUnified = (diffText: string): UnifiedDiffHunk[] => {
  const lines = diffText.split("\n");
  let currentFile = "";
  const hunks: UnifiedDiffHunk[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith("Index:") || line.startsWith("===") || line.startsWith("---") || line.startsWith("+++")) {
      if (line.startsWith("Index:")) currentFile = line.slice("Index:".length).trim().split("/").pop() || "file";
      i++;
      continue;
    }
    if (line.startsWith("@@")) {
      const match = line.match(/@@ -(\d+),\d+ \+(\d+),\d+ @@/);
      const oldStart = match ? parseInt(match[1]) : 0;
      const newStart = match ? parseInt(match[2]) : 0;
      const unifiedLines: UnifiedDiffLine[] = [];
      let oldLineNum = oldStart;
      let newLineNum = newStart;
      let j = i + 1;
      while (j < lines.length && !lines[j].startsWith("@@") && !lines[j].startsWith("Index:")) {
        const contentLine = lines[j];
        if (contentLine.startsWith("+")) {
          unifiedLines.push({ type: "added", lineNumber: newLineNum, content: contentLine.substring(1) });
          newLineNum++;
        } else if (contentLine.startsWith("-")) {
          unifiedLines.push({ type: "removed", lineNumber: oldLineNum, content: contentLine.substring(1) });
          oldLineNum++;
        } else if (contentLine.startsWith(" ")) {
          unifiedLines.push({ type: "context", lineNumber: newLineNum, content: contentLine.substring(1) });
          oldLineNum++;
          newLineNum++;
        }
        j++;
      }
      hunks.push({ file: currentFile, oldStart, newStart, lines: unifiedLines });
      i = j;
      continue;
    }
    i++;
  }
  return hunks;
};

export const detectLanguageFromOutput = (output: string, toolName: string, input?: ToolInput) =>
  detectToolOutputLanguage(toolName, output, input ? { ...input } : undefined);

export { formatInputForDisplay };
