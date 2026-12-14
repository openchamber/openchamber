export type DataFileArtifactState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  name: string;
  path: string;
  sizeBytes: number | null;
  kind: "loading" | "delimited" | "failed" | "sqlite";
  tables?: string[];
  staleWal?: boolean;
  showQuery?: boolean;
  truncated?: boolean;
};

function state(name: string, kind: DataFileArtifactState["kind"], overrides: Partial<DataFileArtifactState> = {}): DataFileArtifactState {
  const filename = `${name}.${kind === "sqlite" ? "sqlite" : "csv"}`;
  return {
    id: `data-file-artifact-${name}`, width: 380, height: 137, direction: "ltr", name: filename,
    path: `/workspace/${filename}`, sizeBytes: 4096, kind, ...overrides,
  };
}

export const dataFileArtifactStates = [
  state("loading", "loading"),
  state("csv", "delimited"),
  state("failed", "failed"),
  state("sqlite-single", "sqlite", { tables: ["orders"] }),
  state("sqlite-multi", "sqlite", { tables: ["orders", "returns"] }),
  state("sqlite-wal", "sqlite", { tables: ["orders"], staleWal: true, sizeBytes: null }),
  state("sqlite-empty", "sqlite", { tables: [] }),
  state("sqlite-first-error", "sqlite", { tables: ["broken"] }),
  state("query-open", "sqlite", { tables: ["orders"], showQuery: true, height: 250 }),
  state("sqlite-truncated", "sqlite", { tables: ["samples"], truncated: true }),
  state("narrow", "delimited", { width: 215, name: "Довга назва документа.csv" }),
  state("rtl", "sqlite", { tables: ["الطلبات", "المرتجعات"], direction: "rtl" }),
];

export function dataFileArtifactCases(selected?: string) {
  return dataFileArtifactStates.filter(({ id, truncated }) => selected ? id === selected : !truncated);
}

export function dataFileArtifactColumns(states: readonly DataFileArtifactState[]) {
  const split = Math.ceil(states.length / 3);
  return [states.slice(0, split), states.slice(split, split * 2), states.slice(split * 2)];
}

export const dataFileCsv = "name,amount\nOrder A,8\nOrder B,13\n";
export const dataFileRows = [["Order A", "8"], ["Order B", "13"]];
export const dataFileErrorQuery = "SELECT * FROM missing_table";
export const dataFileSampleQuery = "SELECT name FROM orders ORDER BY amount DESC";
