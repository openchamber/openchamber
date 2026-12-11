import { files, hasNativeCode } from "./indexeddb/backing";
import type { Cloneable } from "./indexeddb/clone";
import { Database, Factory, OpenRequest } from "./indexeddb/database";
import { VersionChangeEvent } from "./indexeddb/events";
import { type KeyInput, KeyRange } from "./indexeddb/keys";
import { Cursor, CursorWithValue, type Direction, Index, Store } from "./indexeddb/store";
import { Request, Transaction } from "./indexeddb/transaction";

const UNAVAILABLE = "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM";

async function nativeStoreReady(): Promise<boolean> {
  if (!files) return false;
  try {
    await files.names();
    return true;
  } catch (cause) {
    if (!hasNativeCode(cause, UNAVAILABLE)) console.error("IndexedDB is off: its native store failed", cause);
    return false;
  }
}

const GLOBALS = [
  ["indexedDB", new Factory()],
  ["IDBFactory", Factory],
  ["IDBDatabase", Database],
  ["IDBTransaction", Transaction],
  ["IDBObjectStore", Store],
  ["IDBIndex", Index],
  ["IDBCursor", Cursor],
  ["IDBCursorWithValue", CursorWithValue],
  ["IDBKeyRange", KeyRange],
  ["IDBRequest", Request],
  ["IDBOpenDBRequest", OpenRequest],
  ["IDBVersionChangeEvent", VersionChangeEvent],
] as const;

if (!("indexedDB" in globalThis) && (await nativeStoreReady())) {
  for (const [name, value] of GLOBALS) Object.defineProperty(globalThis, name, { value, writable: true, configurable: true });
}

declare global {
  var indexedDB: Factory;
  var IDBFactory: typeof Factory;
  var IDBDatabase: typeof Database;
  var IDBTransaction: typeof Transaction;
  var IDBObjectStore: typeof Store;
  var IDBIndex: typeof Index;
  var IDBCursor: typeof Cursor;
  var IDBCursorWithValue: typeof CursorWithValue;
  var IDBKeyRange: typeof KeyRange;
  var IDBRequest: typeof Request;
  var IDBOpenDBRequest: typeof OpenRequest;
  var IDBVersionChangeEvent: typeof VersionChangeEvent;
  type IDBFactory = Factory;
  type IDBDatabase = Database;
  type IDBTransaction = Transaction;
  type IDBTransactionMode = "readonly" | "readwrite" | "versionchange";
  type IDBObjectStore = Store;
  type IDBIndex = Index;
  type IDBCursor = Cursor;
  type IDBCursorWithValue = CursorWithValue;
  type IDBCursorDirection = Direction;
  type IDBKeyRange = KeyRange;
  type IDBRequest<T = Cloneable> = Request<T>;
  type IDBOpenDBRequest = OpenRequest;
  type IDBVersionChangeEvent = VersionChangeEvent;
  type IDBValidKey = KeyInput;
}
