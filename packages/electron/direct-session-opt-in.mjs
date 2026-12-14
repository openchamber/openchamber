import fs from 'node:fs';
import path from 'node:path';

import { directSessionOptInHostIds } from './direct-session-policy.mjs';

const OPT_IN_FILE_NAME = 'direct-session-hosts.json';

export const directSessionOptInFilePath = (userDataPath) => path.join(userDataPath, OPT_IN_FILE_NAME);

export const createDirectSessionOptInStore = (filePath, { log = console } = {}) => {
  let ids = null;
  const read = () => {
    if (ids) return ids;
    try {
      ids = directSessionOptInHostIds(JSON.parse(fs.readFileSync(filePath, 'utf8')));
    } catch {
      ids = [];
    }
    return ids;
  };
  return {
    read,
    has: (hostId) => read().includes(hostId),
    set: (hostId, enabled) => {
      const next = new Set(read());
      if (enabled) next.add(hostId);
      else next.delete(hostId);
      ids = [...next];
      try {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
        const temporary = `${filePath}.${process.pid}.tmp`;
        fs.writeFileSync(temporary, JSON.stringify(ids));
        fs.renameSync(temporary, filePath);
      } catch (error) {
        log.warn?.('[direct-session] could not save the opt-in list:', error?.message || error);
      }
      return ids;
    },
  };
};
