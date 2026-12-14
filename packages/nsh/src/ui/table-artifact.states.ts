export const tablePrices = "item,price,stock\ntea,2.00,40\ncoffee,3.50,25\nwater,1.50,90\njuice,2.80,12\n";
export const tableQuoted = 'item,note\r\ntea,"green, loose"\r\ncoffee,beans\r\n';
export const tableWideHeader = Array.from({ length: 40 }, (_, column) => `Field ${column + 1}`);
export const tablePasteSample = "lime\t4.99\t8\noat\t2.30\t5";

export function bulkTable(rowCount: number) {
  const header = "a,b,c,d,e";
  const lines = Array.from({ length: rowCount }, (_, row) => `r${row}a,r${row}b,r${row}c,r${row}d,r${row}e`);
  const block = Array.from({ length: rowCount * 2 }, (_, row) => Array.from({ length: 10 }, (_, column) => `p${row}x${column}`));
  return {
    content: [header, ...lines, ""].join("\n"),
    clipboard: block.map((row) => row.join("\t")).join("\n"),
    edited: [header, ...block.map((row) => row.join(",")), ""].join("\n"),
  };
}

type TableState = {
  id: string;
  width: number;
  height: number;
  direction?: "rtl";
  content?: string;
  editable?: boolean;
  size?: number;
  grid?: "details" | "wide";
};

export const tableArtifactStates: readonly TableState[] = [
  { id: "table-artifact-editable", width: 350, height: 169, content: tablePrices, editable: true },
  { id: "table-artifact-readonly", width: 350, height: 147, content: tablePrices, size: 70 },
  { id: "table-artifact-empty", width: 270, height: 82, content: "" },
  { id: "table-artifact-editable-empty", width: 270, height: 108, content: "", editable: true },
  { id: "table-artifact-quoted", width: 350, height: 136, content: tableQuoted, editable: true },
  { id: "table-artifact-one", width: 270, height: 100, content: "item\ntea\n" },
  { id: "table-artifact-details", width: 255, height: 143, direction: "rtl", grid: "details" },
  { id: "table-artifact-wide", width: 350, height: 112, grid: "wide" },
];

export const tableDetails = {
  header: ["שם הפריט עם תיאור ארוך", "Price"],
  rows: [["פריט", "מחיר"], ["תה", "2"], ["מתכון", "3"]],
  rowLabels: [1, 2, 3],
  columnCount: 2,
  dataColumnCount: 2,
  pinnedRows: 1,
  totalRows: 18,
  sizeBytes: 312,
  status: "יש שינויים בקובץ",
  statusHint: "השינוי הגיע מהדיסק",
  commentTarget: { fileLabel: "details.csv", place: "Prices" },
  changedCells: new Set(["1:1"]),
};
