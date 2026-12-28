import { createHash } from "node:crypto";
import { copyFile, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const FORMATS = { ".mjs": "module", ".cjs": "commonjs" };
const LOOKS_LIKE_A_MODULE = /^\s*(?:import\b(?!\s*\()|export\b)/m;

async function packageType(folder, root, known) {
  if (known.has(folder)) return known.get(folder);
  const manifest = await readFile(join(folder, "package.json"), "utf8").catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  const type = manifest !== null ? JSON.parse(manifest).type ?? "none" : folder === root ? "none" : await packageType(dirname(folder), root, known);
  known.set(folder, type);
  return type;
}

export async function compareWithFiles(server, archive) {
  const bytes = await readFile(archive);
  const start = 4 + bytes.readUInt32LE();
  let end = start;
  for (const [name, [at, length]] of Object.entries(JSON.parse(bytes.toString("utf8", 4, start)))) {
    if (!bytes.subarray(start + at, start + at + length).equals(await readFile(join(server, name)))) throw new Error(`The server archive differs from ${name}`);
    end = Math.max(end, start + at + length);
  }
  if (end !== bytes.length) throw new Error(`The server archive has ${bytes.length} bytes, its modules end at ${end}`);
}

export async function archiveServerModules(server) {
  const types = new Map();
  const index = {};
  const bodies = [];
  let at = 0;
  const files = [];
  for (const folder of ["node_modules", "opencode-server"]) {
    for (const entry of await readdir(join(server, folder), { recursive: true, withFileTypes: true })) {
      if (entry.isFile() && /\.[cm]?js$/.test(entry.name)) files.push(join(entry.parentPath, entry.name));
    }
  }
  files.sort();
  const opencode = join(server, "opencode-server/serve.mjs");
  for (const file of files) {
    if (file === opencode) continue;
    const body = await readFile(file);
    const text = body.toString("utf8");
    let format = FORMATS[file.slice(file.lastIndexOf("."))];
    if (!format) {
      const type = await packageType(dirname(file), server, types);
      if (type === "none" && LOOKS_LIKE_A_MODULE.test(text)) continue;
      format = type === "module" ? "module" : "commonjs";
    }
    if (text.startsWith("\uFEFF")) continue;
    index[relative(server, file).split(sep).join("/")] = [at, body.length, format];
    bodies.push(body);
    at += body.length;
  }
  const header = Buffer.from(JSON.stringify(index));
  const length = Buffer.alloc(4);
  length.writeUInt32LE(header.length);
  const archive = Buffer.concat([length, header, ...bodies]);
  const archiveName = `server-modules-${createHash("sha256").update(archive).digest("hex").slice(0, 16)}.bin`;
  await writeFile(join(server, archiveName), archive);
  await compareWithFiles(server, join(server, archiveName));
  const modules = `server-modules.mjs?archive=${archiveName}&size=${archive.length}`;

  const reader = await readFile(join(here, "server-modules.mjs"));
  await copyFile(join(here, "server-modules.mjs"), join(server, "server-modules.mjs"));
  await writeFile(opencode, `import "../${modules}";\n${await readFile(opencode, "utf8")}`);
  const service = join(server, "service.mjs");
  const name = `service-${createHash("sha256").update(reader).update(await readFile(service)).digest("hex").slice(0, 16)}.mjs`;
  await rename(service, join(server, name));
  await writeFile(service, `import "./${modules}";\nawait import("./${name}");\n`);
  return { modules: bodies.length, bytes: at, loose: files.length - bodies.length - 1 };
}
