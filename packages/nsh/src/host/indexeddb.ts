// IndexedDB for packages/ui's stores of record (lib/account/phonePagesNative.ts, the
// transcript and config catalog caches, guest device storage, annotation screenshots,
// browser keys, window attachment drafts): `indexedDB`, `IDBKeyRange` and the IDB classes
// as globals, kept durably in the app's data directory.
//
// Why a real IndexedDB and not routing the callers elsewhere: packages/ui opens its
// databases itself through `indexedDB.open` (phonePagesNative.ts names the global with no
// guard), and no module alias or seam stands between those callers and the global, so
// rerouting would mean changing packages/ui. NSH's own stores do not fit the data either:
// `Storage` holds 5 MB of strings shared with localStorage, and `fs/promises` writes at
// most 8 MiB per call, replaces whole files and never syncs them. So the API is the
// spec's, as far as the callers use it and a little past (indexeddb/*.ts), over
// openchamber-native's IdbFiles, which appends each committed transaction to a log file
// and syncs it before `complete` fires (indexeddb/backing.ts says how several VMs share a
// database).
//
// Feature-detected: installed only when this build's openchamber-native has IdbFiles
// and it answers from a data directory. Elsewhere (the web, the shared-ts sweep, which
// runs without Rust) `indexedDB` stays undefined, as in Bun, and packages/ui takes its
// "no IndexedDB" branch. Every database lives in memory once per VM, so its size is
// bounded by memory, as its callers' caches already bound it.
//
// Not provided: `IDBObjectStore.getAllRecords` and `IDBIndex.getAllRecords`, explicit
// durability options (every commit is synced), and the version change of a database
// open in another VM (only this VM's connections get `versionchange` and `blocked`).

import { files } from "./indexeddb/backing";
import { Database, Factory, OpenRequest } from "./indexeddb/database";
import { VersionChangeEvent } from "./indexeddb/events";
import { KeyRange } from "./indexeddb/keys";
import { Cursor, CursorWithValue, Index, Store } from "./indexeddb/store";
import { Request, Transaction } from "./indexeddb/transaction";

const UNAVAILABLE = "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM";

async function nativeStoreReady(): Promise<boolean> {
  if (!files) return false;
  try {
    await files.names();
    return true;
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== UNAVAILABLE) console.error("IndexedDB is off: its native store failed", error);
    return false;
  }
}

if (!("indexedDB" in globalThis) && (await nativeStoreReady())) {
  const globals: Record<string, unknown> = {
    indexedDB: new Factory(),
    IDBFactory: Factory,
    IDBDatabase: Database,
    IDBTransaction: Transaction,
    IDBObjectStore: Store,
    IDBIndex: Index,
    IDBCursor: Cursor,
    IDBCursorWithValue: CursorWithValue,
    IDBKeyRange: KeyRange,
    IDBRequest: Request,
    IDBOpenDBRequest: OpenRequest,
    IDBVersionChangeEvent: VersionChangeEvent,
  };
  for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}

declare global {
  // As lib.dom declares them, so packages/ui type checks the same; at run time
  // `indexedDB` is undefined where the native store is missing (see above).
  var indexedDB: Factory;
  var IDBKeyRange: typeof KeyRange;
  type IDBFactory = Factory;
  type IDBDatabase = Database;
  type IDBTransaction = Transaction;
  type IDBTransactionMode = "readonly" | "readwrite" | "versionchange";
  type IDBObjectStore = Store;
  type IDBIndex = Index;
  type IDBCursor = Cursor;
  type IDBCursorWithValue = CursorWithValue;
  type IDBCursorDirection = "next" | "nextunique" | "prev" | "prevunique";
  type IDBKeyRange = KeyRange;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type IDBRequest<T = any> = Request<T>;
  type IDBOpenDBRequest = OpenRequest;
  type IDBVersionChangeEvent = VersionChangeEvent;
  type IDBValidKey = number | string | Date | BufferSource | IDBValidKey[];
}
