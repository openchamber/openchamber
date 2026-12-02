import fs from 'node:fs';

const objectKey = (link) => {
  try {
    const stat = fs.statSync(link);
    return `${stat.dev}:${stat.ino}`;
  } catch {
    return null;
  }
};

const openObjects = (procRoot) => {
  const keys = new Set();
  let names = [];
  try {
    names = fs.readdirSync(`${procRoot}/fd`);
  } catch {
    return keys;
  }
  for (const name of names) {
    const key = objectKey(`${procRoot}/fd/${name}`);
    if (key) keys.add(key);
  }
  return keys;
};

const isAnonymous = (link) => {
  try {
    return fs.readlinkSync(link).startsWith('anon_inode:');
  } catch {
    return true;
  }
};

export const closeInheritedDescriptors = ({ platform = process.platform, parentPid = process.ppid, procRoot = '/proc' } = {}) => {
  if (platform !== 'linux' || !parentPid) return [];
  const parentObjects = openObjects(`${procRoot}/${parentPid}`);
  const closed = [];
  for (const name of fs.readdirSync(`${procRoot}/self/fd`)) {
    const fd = Number(name);
    if (!Number.isInteger(fd) || fd <= 2) continue;
    const link = `${procRoot}/self/fd/${fd}`;
    if (isAnonymous(link)) continue;
    const key = objectKey(link);
    if (!key || !parentObjects.has(key)) continue;
    try {
      fs.closeSync(fd);
      closed.push(fd);
    } catch {}
  }
  return closed;
};
