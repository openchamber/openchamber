import { describe, expect, test } from "nsh/test";

import { createConnectionReads, createDirectoryLoads } from "../../src/app/directory-loads";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createDirectoryLoads", () => {
  test("the directories known at connect are left to the full read; a directory added later is read", async () => {
    const reads: string[][] = [];
    const loads = createDirectoryLoads(async (directories) => { reads.push(directories); return true; });
    loads.update("local", new Set(["/a"]));
    expect(reads).toEqual([]);
    loads.update("local", new Set(["/a", "/b"]));
    await settle();
    expect(reads).toEqual([["/b"]]);
    loads.update("local", new Set(["/a", "/b"]));
    expect(reads).toEqual([["/b"]]);
  });

  test("a failed read is not kept as read: the directory is read again when it shows again and on reconnect", async () => {
    const reads: string[][] = [];
    let ok = false;
    const loads = createDirectoryLoads(async (directories) => { reads.push(directories); return ok; });
    loads.update("local", new Set(["/a"]));
    loads.update("local", new Set(["/a", "/b"]));
    await settle();
    loads.update(null, new Set(["/a", "/b"]));
    ok = true;
    loads.update("local", new Set(["/a", "/b"]));
    await settle();
    expect(reads).toEqual([["/b"], ["/b"]]);
    loads.update(null, new Set(["/a", "/b"]));
    loads.update("local", new Set(["/a", "/b"]));
    await settle();
    expect(reads).toEqual([["/b"], ["/b"]]);
  });

  test("a failure on another server is not retried on this one", async () => {
    const reads: string[][] = [];
    const loads = createDirectoryLoads(async (directories) => { reads.push(directories); return false; });
    loads.update("remote", new Set(["/a"]));
    loads.update("remote", new Set(["/a", "/b"]));
    await settle();
    loads.update("local", new Set(["/a", "/b"]));
    await settle();
    expect(reads).toEqual([["/b"]]);
  });
});

describe("createConnectionReads", () => {
  test("the first connection to a server may use the session cache; every reconnect reads the full list again", () => {
    const reads = createConnectionReads();
    expect(reads.next("local")).toBe("cached");
    expect(reads.next("local")).toBe("full");
    expect(reads.next("local")).toBe("full");
    expect(reads.next("remote")).toBe("cached");
  });
});
