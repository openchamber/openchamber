import fs from 'fs';
import path from 'path';

const restrictToOwner = (filePath: string) => {
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    return;
  }
};

export function writeJsonFile<Document extends object>(filePath: string, payload: Document) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpFile = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf8');
  restrictToOwner(tmpFile);
  fs.renameSync(tmpFile, filePath);
  restrictToOwner(filePath);
}
