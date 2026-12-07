import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { writeFileAtomic } from '../../opencode/atomic-write.js';

const entriesSchema = z.record(z.string(), z.union([z.string(), z.strictObject({ deletion: z.string() })]));
type StagedEntries = z.output<typeof entriesSchema>;

export const configSecretStaging = (file: string, key: Uint8Array) => ({
  read() {
    try {
      const encoded = fs.readFileSync(file, 'utf8');
      const [version, nonce, tag, body, extra] = encoded.split('.');
      if (version !== 'v1' || !nonce || !tag || !body || extra !== undefined) throw new Error('Invalid staging format');
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'base64url'), { authTagLength: 16 });
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      const plain = Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]);
      return entriesSchema.parse(JSON.parse(plain.toString('utf8')));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return {};
      throw new Error('Pending configuration secrets are unavailable');
    }
  },
  save(entries: StagedEntries) {
    if (!Object.keys(entries).length) {
      fs.rmSync(file, { force: true });
      return;
    }
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(entries), 'utf8'), cipher.final()]);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writeFileAtomic(file, `v1.${nonce.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${encrypted.toString('base64url')}`, { privateFile: true });
  },
});
