import fs from 'node:fs';

export const INHERITED_DESCRIPTORS_ENV = 'OPENCHAMBER_SERVICE_INHERITED_FDS';

const O_CLOEXEC = 0o2000000;

const isInheritable = (procSelf, fd) => {
  try {
    const flags = /^flags:\s+([0-7]+)/m.exec(fs.readFileSync(`${procSelf}/fdinfo/${fd}`, 'utf8'))?.[1];
    return flags !== undefined && (Number.parseInt(flags, 8) & O_CLOEXEC) === 0;
  } catch {
    return false;
  }
};

export const listInheritableDescriptors = ({ platform = process.platform, procSelf = '/proc/self' } = {}) => {
  if (platform !== 'linux') return [];
  let names = [];
  try {
    names = fs.readdirSync(`${procSelf}/fd`);
  } catch {
    return [];
  }
  return names
    .map(Number)
    .filter((fd) => Number.isInteger(fd) && fd > 2 && isInheritable(procSelf, fd))
    .sort((a, b) => a - b);
};

export const closeInheritedDescriptors = ({ platform = process.platform, env = process.env } = {}) => {
  const listed = env[INHERITED_DESCRIPTORS_ENV];
  delete env[INHERITED_DESCRIPTORS_ENV];
  if (platform !== 'linux' || !listed) return [];
  const closed = [];
  for (const fd of listed.split(',').map(Number)) {
    if (!Number.isInteger(fd) || fd <= 2) continue;
    try {
      fs.closeSync(fd);
      closed.push(fd);
    } catch {}
  }
  return closed;
};
