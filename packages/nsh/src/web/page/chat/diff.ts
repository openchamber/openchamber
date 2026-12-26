import type { PageElement } from "../dom";
import { drawRuns } from "./runs";

type Cell = { number: number; text: string; runs: number[] };
type Line = { old: Cell | null; new: Cell | null; same: boolean };
type Row = { hidden: number } | Line;

export type Diff = { split: boolean; digits: number; rows: Row[] };

type Kind = "same" | "old" | "new";

export type Item = { hidden: number } | { cell: Cell; kind: Kind } | { gap: number };

export function columnOf(rows: readonly Row[], side: "old" | "new" | "both"): Item[] {
  const items: Item[] = [];
  for (const row of rows) {
    if ("hidden" in row) {
      items.push(row);
      continue;
    }
    const kind: Kind = row.same ? "same" : side === "both" ? row.old ? "old" : "new" : side;
    const cell = side === "both" ? row.new ?? row.old : row[side];
    const last = items.at(-1);
    if (cell) items.push({ cell, kind });
    else if (last && "gap" in last) last.gap++;
    else items.push({ gap: 1 });
  }
  return items;
}

const hiddenLabel = (lines: number) => lines ? `${lines} unmodified ${lines === 1 ? "line" : "lines"}` : "";

export function drawDiff(root: PageElement, diff: Diff, classOf: readonly string[]): void {
  const document = root.ownerDocument;
  const make = (parent: PageElement, name: string) => {
    const made = document.createElement("div");
    made.className = name;
    parent.appendChild(made);
    return made;
  };
  const words = (parent: PageElement, text: string) => void parent.appendChild(document.createTextNode(text));
  const draw = (column: PageElement, items: readonly Item[], label: boolean) => {
    for (const item of items) {
      if ("hidden" in item) {
        words(make(column, "ch-dh"), label ? hiddenLabel(item.hidden) : "");
        continue;
      }
      if ("gap" in item) {
        const row = make(column, "ch-dl ch-dl-gap");
        row.style.gridRow = `span ${item.gap}`;
        make(row, "ch-dn");
        make(row, "ch-dc");
        continue;
      }
      const row = make(column, item.kind === "same" ? "ch-dl" : `ch-dl ch-dl-${item.kind}`);
      words(make(row, "ch-dn"), String(item.cell.number));
      drawRuns(make(row, "ch-dc"), `${item.cell.text}\n`, [...item.cell.runs, 1, 0, 0], classOf, 3);
    }
  };
  root.replaceChildren();
  if (!diff.rows.length) return;
  const body = make(root, diff.split ? "ch-db ch-db-split" : "ch-db");
  body.setAttribute("dir", "ltr");
  body.style.setProperty("--ch-digits", String(diff.digits));
  if (!diff.split) return draw(body, columnOf(diff.rows, "both"), true);
  body.style.gridTemplateRows = `repeat(${diff.rows.length},auto)`;
  for (const side of ["old", "new"] as const) draw(make(body, "ch-ds"), columnOf(diff.rows, side), side === "old");
}
