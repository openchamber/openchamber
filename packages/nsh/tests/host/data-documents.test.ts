import { describe, expect, test } from "nsh/test";

import { createOpenDataFileDocument } from "../../src/host/data-documents";
import type { DocumentCall } from "../../src/host/data-documents";
import type { DocumentCalls } from "@/components/views/files/previews/documentProtocol";

type DataOp = Parameters<DocumentCall>[0];
type Answers = Partial<{ [Op in DataOp]: (DocumentCalls[Op]["result"] & { rows?: string[][] }) | Error | null }>;

const bytesOf = (text: string) => Uint8Array.from(new TextEncoder().encode(text));

const opened = (files: { [path: string]: string }, answers: Answers | null) => {
  const calls: string[] = [];
  // SAFETY: each test answers an op with that op's own result.
  const call = (async (op: DataOp, args: DocumentCalls[DataOp]["args"]) => {
    calls.push(`${op} ${JSON.stringify({ ...args, bytes: undefined })}`);
    const answer = answers?.[op];
    if (answer instanceof Error) throw answer;
    return answer;
  }) as DocumentCall;
  const open = createOpenDataFileDocument(() => answers ? call : null);
  const read = (path: string) => open({
    path, rowCap: 2, signal: new AbortController().signal,
    loadBytes: async (name) => {
      if (files[name] === undefined) throw new Error("Not found");
      return bytesOf(files[name]);
    },
  });
  return { calls, read };
};

describe("data file documents", () => {
  test("a database opens, quotes its table, sorts a capped query and closes", async () => {
    const { calls, read } = opened({ "/a.sqlite": "x" }, {
      "sqlite.open": { tables: ['odd"name'], rows: [] },
      "sqlite.query": { columns: ["a"], rows: [["1"]], totalRows: 1 },
      "sqlite.close": null,
    });
    const result = await read("/a.sqlite");
    if (result.status !== "sqlite") throw new Error(result.status);
    const { document } = result;
    expect(document.tables).toEqual(['odd"name']);
    expect(document.staleWal).toBe(false);
    expect(document.selectAll('odd"name')).toBe('SELECT * FROM "odd""name"');
    const signal = new AbortController().signal;
    const table = await document.query({ query: "SELECT a FROM t; ", columns: ["a"], sort: { column: 0, direction: "descending" }, rowCap: 2, signal });
    expect(table.rows).toEqual([["1"]]);
    await document.close();
    const names = calls.map((line) => /"database":"([^"]+)"/.exec(line)?.[1]);
    expect(new Set(names).size).toBe(1);
    expect(calls[1]).toContain(JSON.stringify('SELECT * FROM (SELECT a FROM t) ORDER BY "a" DESC'));
    expect(calls[2]?.startsWith("sqlite.close")).toBe(true);
  });

  test("a write-ahead log with content is reported, an empty one is not", async () => {
    const answers = { "sqlite.open": { tables: [], rows: [] } };
    for (const [wal, stale] of [["pending", true], ["", false]] as const) {
      const result = await opened({ "/a.db": "x", "/a.db-wal": wal }, answers).read("/a.db");
      expect(result.status === "sqlite" && result.document.staleWal).toBe(stale);
    }
  });

  test("Parquet and delimited files go to their own readers with the row cap", async () => {
    const table = { columns: ["a"], rows: [["1"]], totalRows: 1 };
    const { calls, read } = opened({ "/a.parquet": "x", "/a.csv": "a\n1" }, { "parquet.read": table, "delimited.read": table });
    expect(await read("/a.parquet")).toEqual({ status: "table", table });
    expect(await read("/a.csv")).toEqual({ status: "table", table });
    expect(calls).toEqual(['parquet.read {"rowCap":2}', 'delimited.read {"path":"/a.csv","rowCap":2}']);
  });

  test("a file the reader refuses rejects", async () => {
    const { read } = opened({ "/a.sqlite": "x" }, { "sqlite.open": new Error("Not a SQLite database") });
    let message = "";
    await read("/a.sqlite").catch((error: Error) => { message = error.message; });
    expect(message).toBe("Not a SQLite database");
  });

  test("without the worker no file is read", async () => {
    const reads: string[] = [];
    const open = createOpenDataFileDocument(() => null);
    for (const path of ["/a.csv", "/a.sqlite", "/a.parquet"]) {
      let failed = false;
      await open({ path, rowCap: 2, signal: new AbortController().signal, loadBytes: async (name) => { reads.push(name); return bytesOf("x"); } })
        .catch(() => { failed = true; });
      expect(failed).toBe(true);
    }
    expect(reads).toEqual([]);
  });
});
