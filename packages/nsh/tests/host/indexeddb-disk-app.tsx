import { Storage, Text, View, mount } from "nsh";

import "../../src/host/install";

// What the app reports when the disk half cannot give a clean answer (the test's stand-in
// disk plays both): an append that failed and could not be undone, and a new file whose
// directory sync failed after it was renamed into place.

const finished = (transaction: IDBTransaction) => new Promise<string>((resolve) => {
  transaction.oncomplete = () => resolve("complete");
  transaction.onabort = () => resolve(`abort ${transaction.error?.name ?? "null"}`);
});

const openDb = (name: string, version?: number) => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open(name, version);
  request.onupgradeneeded = () => request.result?.createObjectStore("kv");
  request.onsuccess = () => {
    const opened = request.result;
    if (opened) resolve(opened);
    else reject(new Error("open succeeded without a connection"));
  };
  request.onerror = () => reject(request.error);
});

const read = (db: IDBDatabase, key: string) => new Promise<string>((resolve) => {
  const request = db.transaction("kv").objectStore("kv").get(key);
  request.onsuccess = () => resolve(String(request.result));
  request.onerror = () => resolve(`error ${request.error?.name}`);
});

async function put(db: IDBDatabase, key: string, value: string) {
  const tx = db.transaction("kv", "readwrite");
  tx.objectStore("kv").put(value, key);
  return finished(tx);
}

async function exercise() {
  const db = await openDb("uncertain", 1);
  const uncertain = await put(db, "k", "v");
  const refused = await put(db, "k2", "w");
  const memory = await read(db, "k");
  const reopened = await openDb("uncertain");
  const fromDisk = await read(reopened, "k");
  const afterReopen = await put(reopened, "k3", "x");
  await Storage.setItem("uncertain", [uncertain, refused, memory, fromDisk, afterReopen].join(" | "));

  const unsynced = await openDb("unsynced", 1).then(async (fresh) => `${await put(fresh, "k", "x")} ${await read(fresh, "k")}`, (error: DOMException) => `open ${error.name}`);
  await Storage.setItem("unsynced", unsynced);
  await Storage.setItem("done", "yes");
}

function App() {
  return (
    <View>
      <Text>indexeddb disk</Text>
    </View>
  );
}

void exercise().catch((error: Error) => Storage.setItem("done", `error ${error.message}`));
mount(App);
