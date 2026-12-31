import fs from 'node:fs';
import path from 'node:path';
import type { writeJsonFile as Write } from '../../../contracts/lib/linear/json-file.js';

function restrict(file: string) {
  try { fs.chmodSync(file, 0o600); } catch { return; }
}
export const writeJsonFile: typeof Write = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  restrict(tmp);
  fs.renameSync(tmp, file);
  restrict(file);
};
