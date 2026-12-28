import { describe, expect, test } from "nsh/test";

import { createOpenDataFileDocument } from "../../src/host/data-documents";
import type { DocumentCall, DocumentReader } from "../../src/host/data-documents";
import type { DocumentCalls } from "@/components/views/files/previews/documentProtocol";

type DataOp = Parameters<DocumentCall>[0];
type Answers = Partial<{ [Op in DataOp]: (DocumentCalls[Op]["result"] & { rows?: string[][] }) | Error | Promise<never> | null }>;

const bytesOf = (text: string) => Uint8Array.from(new TextEncoder().encode(text));

const opened = (files: { [path: string]: string }, answers: Answers | null) => {
  const calls: string[] = [];
  const reads: string[] = [];
  let sent = "";
  let closed = 0;
  const reader: DocumentReader = {
    send: async (bytes) => { sent += new TextDecoder().decode(bytes); },
    // SAFETY: each test answers an op with that op's own result.
    call: (async (op: DataOp, args: Omit<DocumentCalls[DataOp]["args"], "bytes">) => {
      calls.push(`${op} ${JSON.stringify(args)}`);
      const answer = answers?.[op];
      if (answer instanceof Error) throw answer;
      return answer;
    }) as DocumentCall,
    close: () => { closed += 1; },
  };
  const open = createOpenDataFileDocument(async () => answers ? reader : null);
  const read = (path: string, signal = new AbortController().signal) => open({
    path, rowCap: 2, signal,
    readPieces: async (name, signal, onPiece) => {
      reads.push(name);
      if (files[name] === undefined) throw new Error("Not found");
      for (const letter of files[name]) {
        if (signal.aborted) throw signal.reason;
        await onPiece(bytesOf(letter));
      }
    },
  });
  return { calls, reads, read, sent: () => sent, closed: () => closed };
};

describe("data file documents", () => {
  test("a database opens, quotes its table, sorts a capped query and closes", async () => {
    const { calls, read, sent, closed } = opened({ "/a.sqlite": "xyz" }, {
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
    expect(sent()).toBe("xyz");
    expect(closed()).toBe(0);
    await document.close();
    expect(closed()).toBe(1);
    const names = calls.map((line) => /"database":"([^"]+)"/.exec(line)?.[1]);
    expect(new Set(names).size).toBe(1);
    expect(calls[1]).toContain(JSON.stringify('SELECT * FROM (SELECT a FROM t) ORDER BY "a" DESC'));
    expect(calls[2]?.startsWith("sqlite.close")).toBe(true);
  });

  test("a write-ahead log with content is reported, an empty one is not", async () => {
    const answers = { "sqlite.open": { tables: [], rows: [] } };
    for (const [wal, stale] of [["pending", true], ["", false]] as const) {
      const file = opened({ "/a.db": "x", "/a.db-wal": wal }, answers);
      const result = await file.read("/a.db");
      expect(result.status === "sqlite" && result.document.staleWal).toBe(stale);
      expect(file.sent()).toBe("x");
    }
  });

  test("Parquet and delimited files go to their own readers with the row cap", async () => {
    const table = { columns: ["a"], rows: [["1"]], totalRows: 1 };
    const { calls, read, closed } = opened({ "/a.parquet": "x", "/a.csv": "a\n1" }, { "parquet.read": table, "delimited.read": table });
    expect(await read("/a.parquet")).toEqual({ status: "table", table });
    expect(await read("/a.csv")).toEqual({ status: "table", table });
    expect(calls).toEqual(['parquet.read {"rowCap":2}', 'delimited.read {"path":"/a.csv","rowCap":2}']);
    expect(closed()).toBe(2);
  });

  test("a file the reader refuses rejects and is let go", async () => {
    const { read, closed } = opened({ "/a.sqlite": "x" }, { "sqlite.open": new Error("Not a SQLite database") });
    let message = "";
    await read("/a.sqlite").catch((error: Error) => { message = error.message; });
    expect(message).toBe("Not a SQLite database");
    expect(closed()).toBe(1);
    await read("/gone.csv").catch((error: Error) => { message = error.message; });
    expect(message).toBe("Not found");
    expect(closed()).toBe(2);
  });

  test("a file closed in the middle of a parse stops its reader before the parse answers", async () => {
    for (const [path, op] of [["/a.parquet", "parquet.read"], ["/a.csv", "delimited.read"], ["/a.sqlite", "sqlite.open"]] as const) {
      let stop = (_: Error) => {};
      const pending = new Promise<never>((_, reject) => { stop = reject; });
      const { calls, read, closed } = opened({ [path]: "x" }, { [op]: pending });
      const controller = new AbortController();
      let message = "";
      const reading = read(path, controller.signal).catch((error: Error) => { message = error.message; });
      for (let tries = 0; calls.length === 0 && tries < 50; tries += 1) await Promise.resolve();
      expect(calls.length).toBe(1);
      expect(closed()).toBe(0);
      controller.abort();
      expect(closed()).toBe(1);
      expect(message).toBe("");
      stop(new Error("stopped"));
      await reading;
      expect(message).toBe("stopped");
      expect(closed()).toBe(1);
    }
  });

  test("a file closed before its reader started reads nothing and lets the reader go", async () => {
    const { calls, reads, read, closed } = opened({ "/a.csv": "x" }, {});
    const controller = new AbortController();
    let failed = false;
    const reading = read("/a.csv", controller.signal).catch(() => { failed = true; });
    controller.abort();
    await reading;
    expect(failed).toBe(true);
    expect(closed()).toBe(1);
    expect([...calls, ...reads]).toEqual([]);
  });

  test("a build without a reader says so instead of reading the file", async () => {
    const { read, reads } = opened({ "/a.csv": "x" }, null);
    for (const path of ["/a.csv", "/a.sqlite", "/a.parquet"]) expect(await read(path)).toEqual({ status: "unsupported" });
    expect(reads).toEqual([]);
  });
});
