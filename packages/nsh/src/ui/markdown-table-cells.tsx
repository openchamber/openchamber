import type { JSX } from "nsh";
import type { TextViewCustomNode, TextViewTable } from "nsh/base";

import { TextViewTableActions } from "./markdown-table-actions";

const TABLE_CELL = "table-cell";

export type MarkdownTableCell = {
  pattern: string;
  render: (source: string) => JSX.Element;
  text: (source: string) => string;
};

export const tableCellExtensions = (cell?: MarkdownTableCell) => (cell ? [{ name: TABLE_CELL, pattern: cell.pattern }] : []);

export const drawnTableCell = (node: TextViewCustomNode, cell?: MarkdownTableCell) => (cell && node.name === TABLE_CELL ? cell.render(node.text ?? "") : null);

export const tableActions = (cell?: MarkdownTableCell) => (table: TextViewTable) => (
  <TextViewTableActions table={table} nodeText={(name, source) => (cell && name === TABLE_CELL ? cell.text(source) : "")} />
);
