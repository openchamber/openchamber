import { proseTextDirection } from "@/lib/i18n/textDirection";
import type { TextDirection } from "@/lib/i18n/textDirection";

export class LineDirectionMark {
  constructor(readonly key: string, readonly direction: TextDirection) {}
}

export function withLineDirectionMarks<Chip extends object>(
  nodes: readonly (string | Chip)[],
  keyPrefix: string,
): (string | Chip | LineDirectionMark)[] {
  return markPlainTextLineDirections<Chip | LineDirectionMark>(
    nodes,
    (node): node is Chip => node instanceof Object,
    (direction, line) => new LineDirectionMark(`${keyPrefix}-${line}`, direction),
  );
}

export function markPlainTextLineDirections<T>(
  nodes: readonly (string | T)[],
  isChip: (node: string | T) => node is T,
  markDirection: (dir: TextDirection, line: number) => T,
): (string | T)[] {
  const lines = [""];
  for (const node of nodes) {
    if (isChip(node)) continue;
    const [first, ...rest] = node.split("\n");
    lines[lines.length - 1] += first;
    for (const segment of rest) lines.push(segment);
  }

  const directions = lines.map(proseTextDirection);
  const marked: (string | T)[] = [];
  const appendMark = (line: number) => {
    const direction = directions[line];
    if (direction) marked.push(markDirection(direction, line));
  };

  let line = 0;
  appendMark(line);
  for (const node of nodes) {
    if (isChip(node)) {
      marked.push(node);
      continue;
    }
    node.split("\n").forEach((segment, index) => {
      if (index > 0) {
        marked.push("\n");
        line += 1;
        appendMark(line);
      }
      if (segment) marked.push(segment);
    });
  }
  return marked;
}

export function splitMarkedPlainTextLines<T>(marked: readonly (string | T)[]): (string | T)[][] {
  const lines: (string | T)[][] = [];
  let line: (string | T)[] = [];
  for (const node of marked) {
    if (node === "\n") {
      lines.push(line);
      line = [];
    } else {
      line.push(node);
    }
  }
  if (line.length) lines.push(line);
  return lines;
}
