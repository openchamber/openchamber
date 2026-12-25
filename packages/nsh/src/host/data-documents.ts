import { Documents } from "openchamber-native";

import type { DocumentCalls } from "@/components/views/files/previews/documentProtocol";
import { getFileExtension, isDataFile } from "@/lib/toolHelpers";

import type { DataArtifactSort, OpenDataFileDocument, SqliteDocument } from "../ui/data-file-artifact";

type DataOp = "sqlite.open" | "sqlite.query" | "sqlite.close" | "parquet.read" | "delimited.read";
type Answer<Op extends DataOp> = DocumentCalls[Op]["result"] & { rows: string[][] };
export type DocumentCall = <Op extends DataOp>(op: Op, args: DocumentCalls[Op]["args"]) => Promise<Answer<Op>>;

const callWorker: DocumentCall = async (op, args) => {
  const { bytes, ...rest } = "bytes" in args ? args : { ...args, bytes: undefined };
  return JSON.parse(await Documents.call(op, JSON.stringify(rest), bytes));
};

const quoteSqlName = (name: string): string => `"${name.replace(/"/g, '""')}"`;

const sortedQuery = (query: string, columns: string[], sort: DataArtifactSort | null): string => {
  if (!sort) return query;
  const inner = query.trim().replace(/;\s*$/, "");
  return `SELECT * FROM (${inner}) ORDER BY ${quoteSqlName(columns[sort.column])} ${sort.direction === "ascending" ? "ASC" : "DESC"}`;
};

let nextName = 1;

const openSqlite = async (call: DocumentCall, bytes: Uint8Array<ArrayBuffer>, staleWal: boolean): Promise<SqliteDocument> => {
  const database = `document-${nextName}`;
  nextName += 1;
  const { tables } = await call("sqlite.open", { database, bytes });
  return {
    tables,
    staleWal,
    selectAll: (table) => `SELECT * FROM ${quoteSqlName(table)}`,
    query: ({ query, columns, sort, rowCap }) => call("sqlite.query", { database, query: sortedQuery(query, columns, sort), rowCap }),
    close: async () => { await call("sqlite.close", { database }); },
  };
};

export const createOpenDataFileDocument = (worker: () => DocumentCall | null): OpenDataFileDocument =>
  async ({ path, loadBytes, rowCap, signal }) => {
    const call = worker();
    if (!call) throw new Error("This build cannot read data files");
    const bytes = await loadBytes(path, signal);
    if (!isDataFile(path)) return { status: "table", table: await call("delimited.read", { bytes, path, rowCap }) };
    if (getFileExtension(path) === "parquet") return { status: "table", table: await call("parquet.read", { bytes, rowCap }) };
    const wal = await loadBytes(`${path}-wal`, signal).catch(() => null);
    return { status: "sqlite", document: await openSqlite(call, bytes, Boolean(wal && wal.length > 0)) };
  };

export const openDataFileDocument = createOpenDataFileDocument(() => Documents.available() ? callWorker : null);
