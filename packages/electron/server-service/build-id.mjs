import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const serverBuildSchema = z.object({ server: z.string().min(1) });

const serverBuildOf = (entryPath) => {
  try {
    const parsed = serverBuildSchema.safeParse(JSON.parse(fs.readFileSync(path.join(path.dirname(entryPath), 'server-build.json'), 'utf8')));
    return parsed.success ? `+${parsed.data.server}` : '';
  } catch {
    return '';
  }
};

export const serviceBuildId = (appVersion, entryPath) => {
  try {
    return `${appVersion}+${crypto.createHash('sha256').update(fs.readFileSync(entryPath)).digest('hex').slice(0, 12)}${serverBuildOf(entryPath)}`;
  } catch {
    return appVersion;
  }
};
