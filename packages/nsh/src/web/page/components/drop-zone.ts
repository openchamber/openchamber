import { definePageComponent } from "../components";
import type { Value, Values } from "../dom";
import { fieldsOf, isList, isNumber, isRecord, isWords } from "../guards";
import type { PageProps } from "../seam";
import type { ControlKit } from "./kit";

const DROP_ZONE = new Set(["maxBytes", "disabled", "readInBackground", "holdRead", "onReading", "onFiles"]);
const DEFAULT_MOST_BYTES = 20 * 1024 * 1024;
const MOST_BYTES = 512 * 1024 * 1024;
const TYPES = new Map([
  ["png", "image/png"], ["jpg", "image/jpeg"], ["jpeg", "image/jpeg"], ["gif", "image/gif"], ["webp", "image/webp"], ["heic", "image/heic"],
  ["pdf", "application/pdf"], ["txt", "text/plain"], ["md", "text/markdown"], ["json", "application/json"], ["ts", "text/plain"], ["tsx", "text/plain"],
]);

const isFile = (value: Value): value is File => isRecord(value) && "arrayBuffer" in value;

const typeOf = (name: string) => TYPES.get(/\.([^.]*)$/.exec(name)?.[1]?.toLowerCase() ?? "") ?? "application/octet-stream";

export function safeName(name: string): string {
  const base = (name.split(/[\\/]/).at(-1) ?? "").replace(/[<>:"|?*]/g, "_");
  return base === "" || base === "." || base === ".." ? "attachment" : base;
}

export async function readDrop(props: Values, payload: Value): Promise<Values> {
  const { files } = fieldsOf(payload);
  const most = isNumber(props.maxBytes) && props.maxBytes >= 1 ? Math.min(props.maxBytes, MOST_BYTES) : DEFAULT_MOST_BYTES;
  const given = props.disabled !== true && isList(files) ? files.map(fieldsOf) : [];
  const read = await Promise.all(given.map(async ({ file, name, type, size, status }) => {
    const filename = safeName(isWords(name) ? String(name) : "");
    const large = status === "tooLarge" || (isNumber(size) && size > most);
    const buffer = isFile(file) && !large ? await file.arrayBuffer().catch(() => null) : null;
    const item = buffer && { filename, mime: type || typeOf(filename), size: buffer.byteLength, bytes: new Uint8Array(buffer) };
    return { filename, large, item };
  }));
  return {
    items: read.flatMap(({ item }) => item ?? []),
    rejected: read.filter(({ item }) => !item).map(({ filename }) => filename),
    tooLarge: read.filter(({ large }) => large).map(({ filename }) => filename),
    folders: [],
    id: 0,
  };
}

let reads = 0;

function dropZone(kit: ControlKit, props: PageProps): Value {
  const dropped = (payload: Value) => {
    const id = ++reads;
    kit.emit(zone, props, "onReading", { id });
    void readDrop({ maxBytes: props.maxBytes, disabled: props.disabled }, payload).then((files) => kit.emit(zone, props, "onFiles", { files: { ...files, id } }));
  };
  const zone = kit.control(props, DROP_ZONE, { onFileDrop: () => dropped });
  kit.fill(zone, props);
  return zone;
}

export function defineDropZone(kit: ControlKit): void {
  definePageComponent("FileDropZone", (props) => dropZone(kit, props));
}
