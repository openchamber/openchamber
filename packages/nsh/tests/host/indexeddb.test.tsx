import { expect, open, test } from "nsh/test";

// openchamber-native's IdbFiles is stood in for by a disk in this file's memory that keeps
// the native module's contract (idb_files.rs): one log per database, a file id and a length
// a write must name, ERR_IDB_STALE when they moved, the read answer's bytes. Opening the app
// twice on the same disk is a restart. Module stand-ins get and give JSON: a Uint8Array
// arrives as an object with numeric keys, and bytes go back as an array of numbers.

type Log = { id: string; frames: number[][] };

const nativeError = (code: string, message = `stub ${code}`) => Object.assign(new Error(message), { code });

const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
const u64 = (n: number) => [...u32(n % 2 ** 32), ...u32(Math.floor(n / 2 ** 32))];
const idBytes = (id: string) => {
  const out: number[] = [];
  for (let i = 14; i >= 0; i -= 2) out.push(Number.parseInt(id.slice(i, i + 2), 16));
  return out;
};
const lengthOf = (log: Log) => log.frames.reduce((sum, frame) => sum + 12 + frame.length, 16);
// What a stand-in gets for a Uint8Array argument: the bridge's JSON, an object with numeric keys (or an array).
type Payload = readonly number[] | Readonly<Record<string, number>>;

const listOf = (bytes: Payload) => Object.values(bytes);

let ids = 0;
const nextId = () => (++ids).toString(16).padStart(16, "0");

function disk(options: { refuse?: string } = {}) {
  const logs = new Map<string, Log>();
  const appends: string[] = [];
  const files = {
    "IdbFiles.names": () => [...logs.keys()].sort(),
    "IdbFiles.read": (name: string, file: string, offset: number) => {
      const log = logs.get(name);
      if (!log) return [1, ...u64(0), ...u64(0)];
      const end = lengthOf(log);
      const tail = log.id === file && offset >= 16 && offset <= end;
      const body: number[] = [];
      let at = 16;
      for (const frame of log.frames) {
        if (!tail || at >= offset) {
          body.push(...u32(frame.length));
          for (const byte of frame) body.push(byte);
        }
        at += 12 + frame.length;
      }
      return [tail ? 0 : 1, ...idBytes(log.id), ...u64(end), ...body];
    },
    "IdbFiles.append": (name: string, file: string, offset: number, payload: Payload) => {
      if (name === options.refuse) throw nativeError("ERR_IDB_WRITE", "writing an IndexedDB transaction: No space left on device");
      const log = logs.get(name);
      if (!log) {
        if (file !== "") throw nativeError("ERR_IDB_STALE");
        const created = { id: nextId(), frames: [listOf(payload)] };
        logs.set(name, created);
        appends.push(name);
        return { file: created.id, end: lengthOf(created) };
      }
      if (log.id !== file || lengthOf(log) !== offset) throw nativeError("ERR_IDB_STALE");
      log.frames.push(listOf(payload));
      appends.push(name);
      return { file: log.id, end: lengthOf(log) };
    },
    "IdbFiles.replace": (name: string, file: string, offset: number, payload: Payload) => {
      const log = logs.get(name);
      if (!log || log.id !== file || lengthOf(log) !== offset) throw nativeError("ERR_IDB_STALE");
      const replaced = { id: nextId(), frames: [listOf(payload)] };
      logs.set(name, replaced);
      return { file: replaced.id, end: lengthOf(replaced) };
    },
    "IdbFiles.remove": (name: string) => logs.delete(name),
  };
  return { logs, appends, files };
}

const catalog = '{"defaultProviders":{"chat":"model-25"}}';
const transcript = '[{"info":{"id":"m1","sessionID":"s1","role":"user","time":{"created":1}},"parts":[{"id":"p1","sessionID":"s1","messageID":"m1","type":"text","text":"hello"}]}]';

test("IndexedDB keeps packages/ui's databases as the spec says, and a committed transaction survives a restart", async () => {
  const { logs, files } = disk({ refuse: "t-fail" });

  const first = await open("./indexeddb-app.tsx", { modules: { "openchamber-native": files }, host: { params: { phase: "first" } } });
  await first.waitUntil(() => first.storage().done === "yes", { timeout: 20000 });
  const one = first.storage();

  expect(one.installed).toBe("true");
  expect(one.open).toBe("upgradeneeded 0->1,success v1 auto|items|kv");
  // phonePagesNative.ts: bytes by key, read back on the transaction's complete.
  expect(one.bytes).toBe("Uint8Array 1,2,3");
  // A stored value is a structured clone: later changes to the caller's objects never reach it.
  expect(one.clone).toBe("false 9 0 1 true false 3 true 1");
  expect(one.dataClone).toBe("DataCloneError");
  // windowAttachmentDrafts.ts: a key cursor over an index range, deleting by primary key.
  expect(one.indexCursor).toBe("complete c,i3,i4,i5");
  // configCatalogCache.ts and transcript-cache.ts: count, then delete the oldest by the savedAt index.
  expect(one.prune).toBe("complete c,i5");
  expect(one.ranges).toBe("1,2,a,b,c,d | v-b,v-c | 1 | d=v-d,c=v-c,b=v-b,a=bytes,2=v-2,1=v-1");
  expect(one.abort).toBe("abort null undefined v-b");
  expect(one.requestError).toBe("ConstraintError | error at request | abort ConstraintError | undefined");
  expect(one.prevented).toBe("complete kept");
  // device-storage.ts: requests made after awaiting an earlier one join the same transaction.
  expect(one.awaitInside).toBe("complete v-c+2");
  expect(one.inactive).toBe("TransactionInactiveError");
  expect(one.finishedStore).toBe("InvalidStateError");
  expect(one.readOnly).toBe("ReadOnlyError");
  expect(one.blob).toBe("true s.png image/png shot");
  expect(one.autoIncrement).toBe("1 2 2 two");
  // A write the disk refuses fails the upgrade, so the open fails: nothing reports success that is not on disk.
  expect(one.writeFails).toBe("AbortError upgradeneeded 0->1,error AbortError");
  expect(one.versions).toBe("blocked | blocked,upgradeneeded 1->2,success v2 true | VersionError | AbortError | v2");
  expect(one.deleteDatabase).toBe("deleted");
  expect(one.large).toBe("1000 300 299");
  // The callers themselves, unchanged.
  expect(one.catalogCache).toBe(`${catalog} null`);
  expect(one.transcriptCache).toBe(transcript);
  expect(one.deviceStorage).toBe('{"storage":true,"op":"set"} | {"storage":true,"op":"get","found":true,"value":{"dark":true}} | {"storage":true,"op":"keys","keys":["theme"]} | Device storage authorization changed. | {"storage":true,"op":"keys","keys":["theme"]}');
  expect(logs.has("t-fail")).toBe(false);
  expect(logs.has("t-del")).toBe(false);

  const second = await open("./indexeddb-app.tsx", { modules: { "openchamber-native": files }, host: { params: { phase: "second" } } });
  await second.waitUntil(() => second.storage().done === "yes", { timeout: 20000 });
  const two = second.storage();

  expect(two.reopen).toBe("success v2 added|auto|items|kv");
  expect(two.bytes).toBe("Uint8Array 1,2,3");
  // Aborted and rolled-back writes stay gone; committed ones, indexes included, come back from disk.
  expect(two.kept).toBe("1,2,a,b,blob,c,d,z | v-c+2 | i5,c,after");
  expect(two.blob).toBe("true s.png image/png 7 shot");
  expect(two.autoIncrement).toBe("3");
  expect(two.large).toBe("1000 300 299");
  expect(two.failedNotKept).toBe("openchamber-config-catalog@1,openchamber-guest-device-storage@1,openchamber-transcripts@1,t-large@1,t1@2");
  expect(two.catalogCache).toBe(catalog);
  expect(two.transcriptCache).toBe(transcript);
  expect(two.deviceStorage).toBe('{"storage":true,"op":"get","found":true,"value":{"dark":true}}');
});

test("a transaction another VM's commit overtook aborts instead of writing over it, and the next one rereads the file", async () => {
  const { logs, files } = disk();
  // The app's appends to "race": 1 the upgrade, 2 put k=other, 3 put k=mine, 4 put j=third.
  // Before the fourth, another VM appends the second frame again (k=other) to the same log.
  let appends = 0;
  let other: number[] = [];
  const append = (name: string, file: string, offset: number, payload: Payload) => {
    appends += 1;
    if (appends === 2) other = listOf(payload);
    if (appends === 4) logs.get(name)?.frames.push(other);
    return files["IdbFiles.append"](name, file, offset, payload);
  };
  const app = await open("./indexeddb-race-app.tsx", { modules: { "openchamber-native": { ...files, "IdbFiles.append": append } } });
  await app.waitUntil(() => app.storage().done === "yes", { timeout: 20000 });
  const results = app.storage();
  expect(results.mine).toBe("complete");
  expect(results.third).toBe("abort UnknownError");
  expect(results.thirdKept).toBe("undefined");
  expect(results.reread).toBe("other");
});

test("a write queued while another VM compacted the file lands in the reread data, in memory and on disk", async () => {
  const { logs, files } = disk();
  // The app's appends to "compacted": 1 the upgrade, 2 put k1. After the second, another VM
  // compacts: the same frames under a new file id, so this VM's next transaction rereads it whole.
  let appends = 0;
  const append = (name: string, file: string, offset: number, payload: Payload) => {
    const position = files["IdbFiles.append"](name, file, offset, payload);
    appends += 1;
    const log = logs.get(name);
    if (appends === 2 && log) log.id = nextId();
    return position;
  };
  const modules = { "openchamber-native": { ...files, "IdbFiles.append": append } };
  const writer = await open("./indexeddb-compact-app.tsx", { modules, host: { params: { phase: "write" } } });
  await writer.waitUntil(() => writer.storage().done === "yes", { timeout: 20000 });
  expect(writer.storage().write).toBe("complete");
  expect(writer.storage().values).toBe("a b");
  expect(logs.get("compacted")?.frames.length).toBe(3);

  const reader = await open("./indexeddb-compact-app.tsx", { modules, host: { params: { phase: "read" } } });
  await reader.waitUntil(() => reader.storage().done === "yes", { timeout: 20000 });
  expect(reader.storage().values).toBe("a b");
});

test("a failed write the disk may still hold is never reported as a clean abort, and a renamed file counts as written", async () => {
  const { logs, files } = disk();
  // "uncertain": the second append lands in the log, then fails and cannot be undone
  // (ERR_IDB_UNCERTAIN). "unsynced": the file is created, then its directory sync fails.
  const calls: string[] = [];
  const append = (name: string, file: string, offset: number, payload: Payload) => {
    calls.push(name);
    const position = files["IdbFiles.append"](name, file, offset, payload);
    if (name === "uncertain" && calls.filter((call) => call === name).length === 2) throw nativeError("ERR_IDB_UNCERTAIN");
    return name === "unsynced" && file === "" ? { ...position, durable: false } : position;
  };
  const app = await open("./indexeddb-disk-app.tsx", { modules: { "openchamber-native": { ...files, "IdbFiles.append": append } } });
  await app.waitUntil(() => app.storage().done === "yes", { timeout: 20000 });
  // The uncertain write aborts with UnknownError and the database refuses further writes;
  // the next transaction rereads the log, so memory already shows the write the disk kept,
  // and reopening reads the same.
  expect(app.storage().uncertain).toBe("abort UnknownError | abort UnknownError | v | v | complete");
  expect(calls.filter((call) => call === "uncertain").length).toBe(3);
  expect(logs.get("uncertain")?.frames.length).toBe(3);
  // A file renamed into place holds its transaction, so it completes; only a warning says its name was not synced.
  expect(app.storage().unsynced).toBe("complete x");
});

test("without a native store IndexedDB is not installed, as in Bun", async () => {
  const app = await open("./indexeddb-app.tsx", {
    modules: { "openchamber-native": { "IdbFiles.names": () => { throw nativeError("ERR_FEATURE_UNAVAILABLE_ON_PLATFORM"); } } },
    host: { params: { phase: "probe" } },
  });
  await app.waitUntil(() => app.storage().installed !== undefined);
  expect(app.storage().installed).toBe("false");
});
