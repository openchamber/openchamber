import { describe, expect, test } from 'bun:test';
import { ecdsaVerify, utf8 } from '@openchamber/account-core';

import { browserKeysOf, generateBrowserKeyPairs } from './browserKeys';

describe('browser keys', () => {
  test('keep their private halves inside the browser', async () => {
    const pairs = await generateBrowserKeyPairs();
    for (const pair of [pairs.encryption, pairs.signing]) {
      expect(pair.privateKey.extractable).toBe(false);
      await expect(crypto.subtle.exportKey('jwk', pair.privateKey)).rejects.toThrow();
    }
  });

  test('sign so that the exported public key verifies it', async () => {
    const keys = await browserKeysOf(await generateBrowserKeyPairs());
    const message = utf8('openchamber-account-v1 browser login');
    const signature = await keys.sign(message);
    expect(signature).toHaveLength(64);
    expect(keys.signPublicKey).toHaveLength(65);
    expect(await ecdsaVerify(keys.signPublicKey, signature, message)).toBe(true);
    expect(await ecdsaVerify(keys.signPublicKey, signature, utf8('another message'))).toBe(false);
  });
});
