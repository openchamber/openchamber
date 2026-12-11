import { Storage, Text, View, mount } from "nsh";

import "../../src/host/install";

// One database written while another VM (the test's stand-in disk) appends to the same
// file: the overtaken transaction must abort, and the next transaction must see the other
// VM's write.

const finished = (transaction: IDBTransaction) => new Promise<string>((resolve) => {
  transaction.oncomplete = () => resolve("complete");
  transaction.onabort = () => resolve(`abort ${transaction.error?.name ?? "null"}`);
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
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("race", 1);
    request.onupgradeneeded = () => request.result?.createObjectStore("kv");
    request.onsuccess = () => {
      const opened = request.result;
      if (opened) resolve(opened);
      else reject(new Error("open succeeded without a connection"));
    };
    request.onerror = () => reject(request.error);
  });
  await put(db, "k", "other");
  await Storage.setItem("mine", await put(db, "k", "mine"));
  await Storage.setItem("third", await put(db, "j", "third"));
  await Storage.setItem("thirdKept", await read(db, "j"));
  await Storage.setItem("reread", await read(db, "k"));
  await Storage.setItem("done", "yes");
}

function App() {
  return (
    <View>
      <Text>indexeddb race</Text>
    </View>
  );
}

void exercise().catch((error: Error) => Storage.setItem("done", `error ${error.message}`));
mount(App);
