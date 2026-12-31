import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

export async function checkWindowsFiles(root, arch, sums, directories) {
  const entries = await fs.promises.readdir(root, { recursive: true, withFileTypes: true });
  const actual = [];
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    const file = path.join(entry.parentPath, entry.name);
    if (!entry.isFile()) throw new Error(`Unexpected Windows runtime entry: ${file}`);
    const relative = path.relative(root, file).split(path.sep).join('/');
    if (!directories.some(dir => relative.startsWith(`${dir}/`)) && relative !== 'ui-server.sha256') continue;
    if (/\.(exe|dll|node)$/i.test(relative) && readPeArchitecture(file) !== arch) {
      throw new Error(`Expected Windows ${arch}: ${relative}`);
    }
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    actual.push(`${hash.digest('hex')}  ${relative}`);
  }
  const expected = sums.replaceAll('\\', '/').trimEnd().split(/\r?\n/);
  if (actual.sort().join('\n') !== expected.sort().join('\n')) throw new Error('Windows runtime differs from its manifest');
}

const PE_MACHINE = { x64: 0x8664, arm64: 0xaa64 };

const readBytes = (descriptor, length, position) => {
  const buffer = Buffer.alloc(length);
  return fs.readSync(descriptor, buffer, 0, length, position) === length ? buffer : null;
};

export const readPeArchitecture = (filePath) => {
  const descriptor = fs.openSync(filePath, 'r');
  try {
    const dosHeader = readBytes(descriptor, 64, 0);
    if (!dosHeader || dosHeader.toString('latin1', 0, 2) !== 'MZ') {
      throw new Error(`Expected a Windows executable: ${filePath}`);
    }
    const peHeader = readBytes(descriptor, 6, dosHeader.readUInt32LE(0x3c));
    if (!peHeader || peHeader.toString('latin1', 0, 4) !== 'PE\0\0') {
      throw new Error(`Windows executable has no PE header: ${filePath}`);
    }
    const machine = peHeader.readUInt16LE(4);
    const architecture = Object.entries(PE_MACHINE).find(([, value]) => value === machine)?.[0];
    if (!architecture) throw new Error(`Unsupported PE machine 0x${machine.toString(16)}: ${filePath}`);
    return architecture;
  } finally {
    fs.closeSync(descriptor);
  }
};
