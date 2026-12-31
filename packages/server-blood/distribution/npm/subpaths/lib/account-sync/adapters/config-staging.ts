import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { writeFileAtomic } from '../../opencode/atomic-write.js';
import { isMissingFileError } from '../../shared/file-errors.js';
import type { configSecretStaging as Factory } from '../../../../contracts/lib/account-sync/adapters/config-staging.js';

const schema = z.record(z.string(), z.union([z.string(), z.strictObject({ deletion: z.string() })]));
export const configSecretStaging: typeof Factory = (file, key) => ({
  read() {
    try {
      const [version, nonce, tag, body, extra] = fs.readFileSync(file, 'utf8').split('.');
      if (version !== 'v1' || !nonce || !tag || !body || extra !== undefined) throw new Error('Invalid staging format');
      const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'base64url'), { authTagLength: 16 });
      cipher.setAuthTag(Buffer.from(tag, 'base64url'));
      const value = Buffer.concat([cipher.update(Buffer.from(body, 'base64url')), cipher.final()]);
      return schema.parse(JSON.parse(value.toString()));
    } catch (error) {
      if (error instanceof Error && isMissingFileError(error)) return {};
      throw new Error('Pending configuration secrets are unavailable');
    }
  },
  save(entries) {
    if (!Object.keys(entries).length) return fs.rmSync(file, { force: true });
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    const bytes = Buffer.concat([cipher.update(JSON.stringify(entries)), cipher.final()]);
    const fields = [nonce, cipher.getAuthTag(), bytes].map(part => part.toString('base64url'));
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileAtomic(file, `v1.${fields.join('.')}`, { privateFile: true });
  },
});
