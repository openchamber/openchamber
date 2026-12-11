import { host, Storage, Text, View, mount } from "nsh";

import "../../src/host/install";

import { readCachedCatalog, writeCachedCatalog } from "@/stores/configCatalogCache";
import { readCachedTranscript, writeCachedTranscript } from "@/sync/transcript-cache";
import { runDeviceGuestStorage } from "@/lib/guests/device-storage";

// The host IndexedDB, driven the way packages/ui's callers drive it. `phase` "first" writes,
// "second" is the same disk after a restart (a new VM); the test reads the results from
// Storage. Every step catches its own failure, so one broken step shows as its own result.

async function step(name: string, run: () => Promise<string>) {
  const result = await run().catch((error: Error) => `error ${error.name}: ${error.message}`);
  await Storage.setItem(name, result);
}

const wait = (ms = 0) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const requestDone = <T,>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

const finished = (transaction: IDBTransaction) => new Promise<string>((resolve) => {
  transaction.oncomplete = () => resolve("complete");
  transaction.onabort = () => resolve(`abort ${transaction.error?.name ?? "null"}`);
});

function openDb(name: string, version?: number, upgrade?: (db: IDBDatabase, oldVersion: number) => void, log: string[] = []) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, version);
    request.onupgradeneeded = (event) => {
      const { oldVersion, newVersion } = event as IDBVersionChangeEvent;
      log.push(`upgradeneeded ${oldVersion}->${newVersion}`);
      upgrade?.(request.result, oldVersion);
    };
    request.onblocked = () => log.push("blocked");
    request.onsuccess = () => {
      log.push("success");
      resolve(request.result);
    };
    request.onerror = () => {
      log.push(`error ${request.error?.name}`);
      reject(request.error);
    };
  });
}

/** phonePagesNative.ts's inStore, as written there. */
const inStore = async <Result,>(db: IDBDatabase, mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<Result> => {
  const transaction = db.transaction("kv", mode);
  const request = work(transaction.objectStore("kv"));
  return new Promise<Result>((resolve, reject) => {
    const failed = () => reject(transaction.error ?? request.error ?? new Error("The page store request failed"));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = failed;
    transaction.onerror = failed;
  });
};

const upgradeV1 = (db: IDBDatabase) => {
  db.createObjectStore("kv");
  db.createObjectStore("items", { keyPath: "id" }).createIndex("savedAt", "savedAt");
  db.createObjectStore("auto", { keyPath: "id", autoIncrement: true });
};

const identity = { runtimeKey: "runtime-a", guestId: "notes", storageId: "123e4567-e89b-42d3-a456-426614174000" };

const transcript = [{
  info: { id: "m1", sessionID: "s1", role: "user", time: { created: 1 } },
  parts: [{ id: "p1", sessionID: "s1", messageID: "m1", type: "text", text: "hello" }],
}];

async function first() {
  const log: string[] = [];
  const db = await openDb("t1", 1, upgradeV1, log);
  await step("open", async () => `${log.join(",")} v${db.version} ${[...db.objectStoreNames].join("|")}`);

  await step("bytes", async () => {
    await inStore(db, "readwrite", (store) => store.put(new Uint8Array([1, 2, 3]), "a"));
    const value = await inStore<unknown>(db, "readonly", (store) => store.get("a"));
    return value instanceof Uint8Array ? `Uint8Array ${[...value].join(",")}` : `not bytes: ${String(value)}`;
  });

  await step("clone", async () => {
    const holes: number[] = [];
    holes[0] = 1;
    holes[2] = 3;
    const original = { id: "c", savedAt: 9, when: new Date(0), map: new Map([["k", 1]]), set: new Set(["s"]), holes, shared: null as unknown };
    const inner = { x: 1 };
    original.shared = [inner, inner];
    const tx = db.transaction("items", "readwrite");
    tx.objectStore("items").put(original);
    original.savedAt = 10;
    inner.x = 2;
    await finished(tx);
    const read = await requestDone(db.transaction("items").objectStore("items").get("c")) as typeof original;
    const shared = read.shared as Array<{ x: number }>;
    return [read === original, read.savedAt, read.when instanceof Date && read.when.getTime(), read.map.get("k"), read.set.has("s"), 1 in read.holes, read.holes.length, shared[0] === shared[1], shared[0].x].join(" ");
  });

  await step("dataClone", async () => {
    const tx = db.transaction("kv", "readwrite");
    try {
      tx.objectStore("kv").put({ run() {} }, "f");
      return "stored";
    } catch (error) {
      return (error as DOMException).name;
    } finally {
      await finished(tx);
    }
  });

  await step("indexCursor", async () => {
    // windowAttachmentDrafts.ts: an index key cursor over an upper bound deleting by primaryKey, then gets in the same transaction.
    const tx = db.transaction("items", "readwrite");
    const store = tx.objectStore("items");
    for (const n of [5, 1, 4, 2, 3]) store.put({ id: `i${n}`, savedAt: n });
    const expired = store.index("savedAt").openKeyCursor(IDBKeyRange.upperBound(3, true));
    expired.onsuccess = () => {
      const cursor = expired.result;
      if (!cursor) return;
      store.delete(cursor.primaryKey);
      cursor.continue();
    };
    const outcome = await finished(tx);
    const keys = await requestDone(db.transaction("items").objectStore("items").getAllKeys());
    return `${outcome} ${keys.join(",")}`;
  });

  await step("prune", async () => {
    // configCatalogCache.ts's pruneCachedCatalogs, keeping 2 of the index's oldest-first order.
    const tx = db.transaction("items", "readwrite");
    const store = tx.objectStore("items");
    const done = finished(tx);
    const countRequest = store.count();
    countRequest.onsuccess = () => {
      let excess = countRequest.result - 2;
      if (excess <= 0) return;
      const cursorRequest = store.index("savedAt").openKeyCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor || excess <= 0) return;
        store.delete(cursor.primaryKey);
        excess -= 1;
        cursor.continue();
      };
    };
    const outcome = await done;
    return `${outcome} ${(await requestDone(db.transaction("items").objectStore("items").getAllKeys())).join(",")}`;
  });

  await step("ranges", async () => {
    const tx = db.transaction("kv", "readwrite");
    const store = tx.objectStore("kv");
    for (const key of ["b", "c", "d", 2, 1]) store.put(`v-${key}`, key);
    await finished(tx);
    const read = db.transaction("kv").objectStore("kv");
    const all = await requestDone(read.getAllKeys());
    const bound = await requestDone(read.getAll(IDBKeyRange.bound("b", "d", false, true)));
    const counted = await requestDone(read.count("c"));
    const back: unknown[] = [];
    await new Promise<void>((resolve) => {
      const cursor = read.openCursor(null, "prev");
      cursor.onsuccess = () => {
        const at = cursor.result;
        if (!at) return resolve();
        back.push(`${String(at.key)}=${String(at.value instanceof Uint8Array ? "bytes" : at.value)}`);
        at.continue();
      };
    });
    return `${all.join(",")} | ${bound.join(",")} | ${counted} | ${back.join(",")}`;
  });

  await step("abort", async () => {
    const tx = db.transaction("kv", "readwrite");
    tx.objectStore("kv").put("gone", "x");
    tx.objectStore("kv").delete("b");
    const done = finished(tx);
    tx.abort();
    const outcome = await done;
    const read = db.transaction("kv").objectStore("kv");
    return `${outcome} ${String(await requestDone(read.get("x")))} ${String(await requestDone(read.get("b")))}`;
  });

  await step("requestError", async () => {
    // An add over an existing key fails; nobody cancels it, so the transaction aborts and its earlier put rolls back.
    const tx = db.transaction("kv", "readwrite");
    const store = tx.objectStore("kv");
    store.put("rolled back", "y");
    const add = store.add("dup", "c");
    let seen = "";
    add.onerror = () => { seen = add.error?.name ?? "none"; };
    let bubbled = "";
    tx.onerror = (event) => { bubbled = `${event.type} at ${event.target === add ? "request" : "other"}`; };
    const outcome = await finished(tx);
    return `${seen} | ${bubbled} | ${outcome} | ${String(await requestDone(db.transaction("kv").objectStore("kv").get("y")))}`;
  });

  await step("prevented", async () => {
    const tx = db.transaction("kv", "readwrite");
    const store = tx.objectStore("kv");
    store.put("kept", "z");
    const add = store.add("dup", "c");
    add.onerror = (event) => event.preventDefault();
    const outcome = await finished(tx);
    return `${outcome} ${String(await requestDone(db.transaction("kv").objectStore("kv").get("z")))}`;
  });

  await step("awaitInside", async () => {
    // device-storage.ts: await one request's promise, then make the next ones in the same transaction.
    const tx = db.transaction(["kv", "items"], "readwrite");
    const done = finished(tx);
    const kv = tx.objectStore("kv");
    const before = await requestDone(kv.get("c"));
    const items = tx.objectStore("items");
    const count = await requestDone(items.count());
    kv.put(`${String(before)}+${count}`, "c");
    items.put({ id: "after", savedAt: 100 });
    return `${await done} ${String(await requestDone(db.transaction("kv").objectStore("kv").get("c")))}`;
  });

  await step("inactive", async () => {
    // A request on a transaction that is no longer active: TransactionInactiveError (IDB 3,
    // IDBObjectStore.get step 5). The store is taken while the transaction is active, since
    // objectStore() on a finished transaction throws InvalidStateError (IDBTransaction.objectStore step 1).
    const tx = db.transaction("kv", "readonly");
    const store = tx.objectStore("kv");
    await finished(tx);
    try {
      store.get("a");
      return "accepted";
    } catch (error) {
      return (error as DOMException).name;
    }
  });

  await step("finishedStore", async () => {
    const tx = db.transaction("kv", "readonly");
    await finished(tx);
    try {
      tx.objectStore("kv");
      return "accepted";
    } catch (error) {
      return (error as DOMException).name;
    }
  });

  await step("readOnly", async () => {
    const tx = db.transaction("kv");
    try {
      tx.objectStore("kv").put("no", "ro");
      return "accepted";
    } catch (error) {
      return (error as DOMException).name;
    }
  });

  await step("blob", async () => {
    // annotationScreenshotStore.ts keeps a Blob, windowAttachmentDrafts.ts a File.
    const file = new File([new TextEncoder().encode("shot")], "s.png", { type: "image/png", lastModified: 7 });
    await inStore(db, "readwrite", (store) => store.put({ file, note: "n" }, "blob"));
    const read = await inStore<{ file: File }>(db, "readonly", (store) => store.get("blob"));
    return `${read.file instanceof File} ${read.file.name} ${read.file.type} ${await read.file.text()}`;
  });

  await step("autoIncrement", async () => {
    const tx = db.transaction("auto", "readwrite");
    const first = tx.objectStore("auto").add({ name: "one" });
    const second = tx.objectStore("auto").add({ name: "two" });
    await finished(tx);
    const read = await requestDone(db.transaction("auto").objectStore("auto").get(2)) as { id: number; name: string };
    return `${String(first.result)} ${String(second.result)} ${read.id} ${read.name}`;
  });

  await step("writeFails", async () => {
    // The stand-in disk refuses appends to "t-fail": the transaction aborts and nothing stays in memory.
    const log: string[] = [];
    const outcome = await openDb("t-fail", 1, (fresh) => fresh.createObjectStore("kv"), log).then(() => "opened", (error: DOMException) => error.name);
    return `${outcome} ${log.join(",")}`;
  });

  await step("versions", async () => {
    const steps: string[] = [];
    // device-storage.ts and browserKeys.ts listen for blocked: a connection still open holds an upgrade until it closes.
    const upgradeLog: string[] = [];
    const upgraded = openDb("t1", 2, (fresh, old) => { if (old === 1) fresh.createObjectStore("added"); }, upgradeLog);
    await wait(10);
    steps.push(upgradeLog.join(","));
    db.close();
    const db2 = await upgraded;
    steps.push(`${upgradeLog.join(",")} v${db2.version} ${db2.objectStoreNames.contains("added")}`);
    db2.onversionchange = () => db2.close();
    const lower = await openDb("t1", 1).then(() => "opened", (error: DOMException) => error.name);
    steps.push(lower);
    const aborted = await openDb("t1", 3, () => { throw new Error("upgrade fails"); }).then(() => "opened", (error: DOMException) => error.name);
    steps.push(aborted);
    const current = await openDb("t1");
    steps.push(`v${current.version}`);
    current.close();
    db2.close();
    return steps.join(" | ");
  });

  await step("deleteDatabase", async () => {
    const doomed = await openDb("t-del", 1, (fresh) => fresh.createObjectStore("kv"));
    doomed.close();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase("t-del");
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
    const names = (await indexedDB.databases()).map((entry) => entry.name);
    return names.includes("t-del") ? "still there" : "deleted";
  });

  await step("catalogCache", async () => {
    for (let i = 0; i < 26; i++) await writeCachedCatalog("runtime-a", `dir-${i}`, { defaultProviders: { chat: `model-${i}` } });
    const newest = await readCachedCatalog("runtime-a", "dir-25");
    const oldest = await readCachedCatalog("runtime-a", "dir-0");
    return `${JSON.stringify(newest)} ${String(oldest)}`;
  });

  await step("transcriptCache", async () => {
    await writeCachedTranscript("runtime-a", "s1", transcript as never);
    return JSON.stringify(await readCachedTranscript("runtime-a", "s1"));
  });

  await step("large", async () => {
    // A value and a frame past the encoder's first 256-byte buffer.
    const large = await openDb("t-large", 1, (fresh) => fresh.createObjectStore("kv"));
    await inStore(large, "readwrite", (store) => store.put({ text: "x".repeat(1000), numbers: Array.from({ length: 300 }, (_, i) => i) }, "big"));
    const read = await inStore<{ text: string; numbers: number[] }>(large, "readonly", (store) => store.get("big"));
    return `${read.text.length} ${read.numbers.length} ${read.numbers[299]}`;
  });

  await step("deviceStorage", async () => {
    const set = await runDeviceGuestStorage(identity, { op: "set", key: "theme", value: { dark: true } }, () => true);
    const get = await runDeviceGuestStorage(identity, { op: "get", key: "theme" }, () => true);
    const keys = await runDeviceGuestStorage(identity, { op: "keys" }, () => true);
    const refused = await runDeviceGuestStorage(identity, { op: "set", key: "late", value: 1 }, () => false).then(() => "stored", (error: Error) => error.message);
    const after = await runDeviceGuestStorage(identity, { op: "keys" }, () => true);
    return [set, get, keys, refused, after].map((value) => (typeof value === "string" ? value : JSON.stringify(value))).join(" | ");
  });
}

async function second() {
  const log: string[] = [];
  const db = await openDb("t1", undefined, undefined, log);
  await step("reopen", async () => `${log.join(",")} v${db.version} ${[...db.objectStoreNames].join("|")}`);
  await step("bytes", async () => {
    const value = await inStore<unknown>(db, "readonly", (store) => store.get("a"));
    return value instanceof Uint8Array ? `Uint8Array ${[...value].join(",")}` : `not bytes: ${String(value)}`;
  });
  await step("kept", async () => {
    const kv = db.transaction("kv").objectStore("kv");
    const keys = await requestDone(kv.getAllKeys());
    const c = await requestDone(kv.get("c"));
    const items = await requestDone(db.transaction("items").objectStore("items").index("savedAt").getAllKeys());
    return `${keys.join(",")} | ${String(c)} | ${items.join(",")}`;
  });
  await step("blob", async () => {
    const read = await inStore<{ file: File }>(db, "readonly", (store) => store.get("blob"));
    return `${read.file instanceof File} ${read.file.name} ${read.file.type} ${read.file.lastModified} ${await read.file.text()}`;
  });
  await step("autoIncrement", async () => {
    const tx = db.transaction("auto", "readwrite");
    const next = tx.objectStore("auto").add({ name: "three" });
    await finished(tx);
    return String(next.result);
  });
  await step("large", async () => {
    const large = await openDb("t-large");
    const read = await inStore<{ text: string; numbers: number[] }>(large, "readonly", (store) => store.get("big"));
    return `${read.text.length} ${read.numbers.length} ${read.numbers[299]}`;
  });
  await step("failedNotKept", async () => (await indexedDB.databases()).map((entry) => `${entry.name}@${entry.version}`).sort().join(","));
  await step("catalogCache", async () => JSON.stringify(await readCachedCatalog("runtime-a", "dir-25")));
  await step("transcriptCache", async () => JSON.stringify(await readCachedTranscript("runtime-a", "s1")));
  await step("deviceStorage", async () => JSON.stringify(await runDeviceGuestStorage(identity, { op: "get", key: "theme" }, () => true)));
}

async function exercise() {
  await Storage.setItem("installed", String(typeof globalThis.indexedDB === "object"));
  if (host.params.phase === "second") await second();
  else if (host.params.phase === "first") await first();
  await Storage.setItem("done", "yes");
}

function App() {
  return (
    <View>
      <Text>indexeddb</Text>
    </View>
  );
}

void exercise();
mount(App);
