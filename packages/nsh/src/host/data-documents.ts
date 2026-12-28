import { Documents } from "openchamber-native";

import type { DocumentCalls } from "@/components/views/files/previews/documentProtocol";
import { getFileExtension, isDataFile } from "@/lib/toolHelpers";

import type { DataArtifactSort, OpenDataFileDocument, ReadPieces, SqliteDocument } from "../ui/data-file-artifact";

type DataOp = "sqlite.open" | "sqlite.query" | "sqlite.close" | "parquet.read" | "delimited.read";
type Answer<Op extends DataOp> = DocumentCalls[Op]["result"] & { rows: string[][] };
export type DocumentCall = <Op extends DataOp>(op: Op, args: Omit<DocumentCalls[Op]["args"], "bytes">) => Promise<Answer<Op>>;
export type DocumentReader = { send: (bytes: Uint8Array<ArrayBuffer>) => Promise<void>; call: DocumentCall; close: () => void };

const openReader = async (): Promise<DocumentReader | null> => {
  const file = await Documents.open();
  if (file === null || file === undefined) return null;
  return {
    send: (bytes) => Documents.send(file, bytes),
    call: async (op, args) => JSON.parse(await Documents.call(file, op, JSON.stringify(args))),
    close: () => Documents.close(file),
  };
};

const quoteSqlName = (name: string): string => `"${name.replace(/"/g, '""')}"`;

const sortedQuery = (query: string, columns: string[], sort: DataArtifactSort | null): string => {
  if (!sort) return query;
  const inner = query.trim().replace(/;\s*$/, "");
  return `SELECT * FROM (${inner}) ORDER BY ${quoteSqlName(columns[sort.column])} ${sort.direction === "ascending" ? "ASC" : "DESC"}`;
};

let nextName = 1;

const openSqlite = async ({ call, close }: DocumentReader, staleWal: boolean): Promise<SqliteDocument> => {
  const database = `document-${nextName}`;
  nextName += 1;
  const { tables } = await call("sqlite.open", { database });
  return {
    tables,
    staleWal,
    selectAll: (table) => `SELECT * FROM ${quoteSqlName(table)}`,
    query: ({ query, columns, sort, rowCap }) => call("sqlite.query", { database, query: sortedQuery(query, columns, sort), rowCap }),
    close: async () => {
      const dropped = call("sqlite.close", { database }).catch(() => undefined);
      close();
      await dropped;
    },
  };
};

const hasContent = async (path: string, readPieces: ReadPieces, signal: AbortSignal): Promise<boolean> => {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal.addEventListener("abort", stop, { once: true });
  let found = false;
  await readPieces(path, controller.signal, async (bytes) => {
    if (bytes.length === 0) return;
    found = true;
    controller.abort();
  }).catch(() => undefined);
  signal.removeEventListener("abort", stop);
  return found;
};

export const createOpenDataFileDocument = (open: () => Promise<DocumentReader | null>): OpenDataFileDocument =>
  async ({ path, readPieces, rowCap, signal }) => {
    const reader = await open();
    if (!reader) return { status: "unsupported" };
    let kept = false;
    let closed = false;
    const close = () => {
      if (!closed) reader.close();
      closed = true;
    };
    signal.addEventListener("abort", close, { once: true });
    try {
      if (signal.aborted) throw signal.reason;
      await readPieces(path, signal, reader.send);
      if (!isDataFile(path)) return { status: "table", table: await reader.call("delimited.read", { path, rowCap }) };
      if (getFileExtension(path) === "parquet") return { status: "table", table: await reader.call("parquet.read", { rowCap }) };
      const document = await openSqlite(reader, await hasContent(`${path}-wal`, readPieces, signal));
      kept = true;
      return { status: "sqlite", document };
    } finally {
      signal.removeEventListener("abort", close);
      if (!kept) close();
    }
  };

export const openDataFileDocument = createOpenDataFileDocument(openReader);
