import { host, Storage, Text, View, mount } from "nsh";

import "../../src/host/install";

// Another VM compacts the file this VM writes to (the test's stand-in disk gives the log a
// new id after this VM's second write). The next write is queued before its transaction
// starts and rereads the file; it must land in the data read then, in memory and on disk.

const finished = (transaction: IDBTransaction) => new Promise<string>((resolve) => {
  transaction.oncomplete = () => resolve("complete");
  transaction.onabort = () => resolve(`abort ${transaction.error?.name ?? "null"}`);
});

const read = (db: IDBDatabase, key: string) => new Promise<string>((resolve) => {
  const request = db.transaction("kv").objectStore("kv").get(key);
  request.onsuccess = () => resolve(String(request.result));
  request.onerror = () => resolve(`error ${request.error?.name}`);
});

async function exercise() {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("compacted", 1);
    request.onupgradeneeded = () => request.result?.createObjectStore("kv");
    request.onsuccess = () => {
      const opened = request.result;
      if (opened) resolve(opened);
      else reject(new Error("open succeeded without a connection"));
    };
    request.onerror = () => reject(request.error);
  });
  if (host.params.phase === "write") {
    const first = db.transaction("kv", "readwrite");
    first.objectStore("kv").put("a", "k1");
    await finished(first);
    const second = db.transaction("kv", "readwrite");
    second.objectStore("kv").put("b", "k2");
    await Storage.setItem("write", await finished(second));
  }
  await Storage.setItem("values", `${await read(db, "k1")} ${await read(db, "k2")}`);
  await Storage.setItem("done", "yes");
}

function App() {
  return (
    <View>
      <Text>indexeddb compact</Text>
    </View>
  );
}

void exercise().catch((error: Error) => Storage.setItem("done", `error ${error.message}`));
mount(App);
