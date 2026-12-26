
type ParsedDiffHunk = {
  oldStart: number;
  newStart: number;
  oldLines: string[];
  newLines: string[];
  oldEndsWithoutNewline: boolean;
  newEndsWithoutNewline: boolean;
};

const parseUnifiedDiffHunks = (patch: string, keepCarriageReturns = false): ParsedDiffHunk[] => {
  const lines = patch.split(keepCarriageReturns ? '\n' : /\r?\n/);
  const hunks: ParsedDiffHunk[] = [];

  let current: ParsedDiffHunk | null = null;
  let previous = '';

  for (const line of lines) {
    const headerMatch = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (headerMatch) {
      if (current) {
        hunks.push(current);
      }
      current = {
        oldStart: Number(headerMatch[1] || 1),
        newStart: Number(headerMatch[2] || 1),
        oldLines: [],
        newLines: [],
        oldEndsWithoutNewline: false,
        newEndsWithoutNewline: false,
      };
      previous = line;
      continue;
    }

    if (!current) continue;

    if (line.startsWith('\\ No newline')) {
      if (!previous.startsWith('+')) current.oldEndsWithoutNewline = true;
      if (!previous.startsWith('-')) current.newEndsWithoutNewline = true;
      continue;
    }
    previous = line;

    if (line.startsWith('-')) {
      current.oldLines.push(line.slice(1));
      continue;
    }

    if (line.startsWith('+')) {
      current.newLines.push(line.slice(1));
      continue;
    }

    if (line.startsWith(' ')) {
      const content = line.slice(1);
      current.oldLines.push(content);
      current.newLines.push(content);
    }
  }

  if (current) {
    hunks.push(current);
  }

  return hunks;
};

const isBlank = (line: string): boolean => line.trim().length === 0;

const detectStrippedIndent = (fileLines: string[], hunks: ParsedDiffHunk[]): string | null => {
  let prefix: string | null = null;
  for (const hunk of hunks) {
    const startIndex = Math.max(0, hunk.newStart - 1);
    for (let offset = 0; offset < hunk.newLines.length; offset += 1) {
      const patchLine = hunk.newLines[offset] ?? '';
      if (isBlank(patchLine)) continue;
      const fileLine = fileLines[startIndex + offset];
      if (fileLine === undefined || !fileLine.endsWith(patchLine)) return null;
      const candidate = fileLine.slice(0, fileLine.length - patchLine.length);
      if (!isBlank(candidate)) return null;
      if (prefix === null) {
        prefix = candidate;
      } else if (candidate.length !== prefix.length) {
        return null;
      }
    }
  }
  return prefix ?? '';
};

export const isFileDeletionPatch = (patch: string): boolean => {
  const hunks = parseUnifiedDiffHunks(patch);
  return hunks.length > 0 && hunks.every((hunk) => hunk.newLines.length === 0);
};

export const reconstructOriginalContentFromPatch = (modifiedContent: string, patch: string): string | null => {
  const preserveLineEndings = patch.includes('\r\n') && /^@@ [^\r\n]*\n/m.test(patch);
  const hunks = parseUnifiedDiffHunks(patch, preserveLineEndings);
  if (hunks.length === 0) {
    return null;
  }

  const eol = !preserveLineEndings && modifiedContent.includes('\r\n') ? '\r\n' : '\n';
  const lines = modifiedContent.split(eol);
  const endsWithNewline = lines.at(-1) === '';
  if (endsWithNewline) lines.pop();
  const prefix = detectStrippedIndent(lines, hunks) ?? '';
  for (let index = hunks.length - 1; index >= 0; index -= 1) {
    const hunk = hunks[index];
    if (!hunk) {
      continue;
    }
    const replaceCount = hunk.newLines.length;
    const startIndex = replaceCount === 0 ? hunk.newStart : Math.max(0, hunk.newStart - 1);
    const oldLines = prefix
      ? hunk.oldLines.map((line) => (isBlank(line) ? line : prefix + line))
      : hunk.oldLines;
    lines.splice(startIndex, replaceCount, ...oldLines);
  }

  const last = hunks[hunks.length - 1];
  if (lines.length && !last.oldEndsWithoutNewline && (last.newEndsWithoutNewline || endsWithNewline)) lines.push('');
  return lines.join(eol);
};

const joinLines = (lines: string[], endsWithoutNewline: boolean): string =>
  lines.length === 0 ? '' : `${lines.join('\n')}${endsWithoutNewline ? '' : '\n'}`;

export const fileSidesFromFullPatch = (patch: string): { original: string; modified: string } | null => {
  const hunks = parseUnifiedDiffHunks(patch, true);
  const hunk = hunks.length === 1 ? hunks[0] : undefined;
  if (!hunk || hunk.oldStart > 1 || hunk.newStart > 1) return null;
  return {
    original: joinLines(hunk.oldLines, hunk.oldEndsWithoutNewline),
    modified: joinLines(hunk.newLines, hunk.newEndsWithoutNewline),
  };
};
