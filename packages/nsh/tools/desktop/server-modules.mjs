import { fstatSync, openSync, readSync } from "node:fs";
import { registerHooks } from "node:module";

const root = new URL("./", import.meta.url).href;
const wanted = new URL(import.meta.url).searchParams;

function openArchive() {
  try {
    const name = wanted.get("archive");
    const file = openSync(new URL(name, root), "r");
    const { size } = fstatSync(file);
    if (size !== Number(wanted.get("size"))) throw new Error(`${name} has ${size} bytes instead of ${wanted.get("size")}`);
    const read = (at, length) => {
      const bytes = Buffer.allocUnsafe(length);
      for (let done = 0; done < length;) {
        const count = readSync(file, bytes, done, length - done, at + done);
        if (count === 0) throw new Error(`${name} is cut short`);
        done += count;
      }
      return bytes;
    };
    const length = read(0, 4).readUInt32LE();
    const modules = new Map(Object.entries(JSON.parse(read(4, length).toString("utf8"))));
    return { read, start: 4 + length, modules };
  } catch (error) {
    console.warn("[modules] reading the server's modules one by one:", error?.message || error);
    return null;
  }
}

const archive = openArchive();
if (archive) {
  registerHooks({
    load(url, context, nextLoad) {
      const found = url.startsWith(root) ? archive.modules.get(decodeURIComponent(url.slice(root.length))) : undefined;
      if (!found) return nextLoad(url, context);
      const [at, length, format] = found;
      return { format, source: archive.read(archive.start + at, length).toString("utf8"), shortCircuit: true };
    },
  });
}
