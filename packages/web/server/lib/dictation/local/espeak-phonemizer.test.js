import { describe, expect, it } from 'vitest';
import { existsSync } from 'fs';
import { createRequire } from 'module';
import path from 'path';

import {
  applyPiperLoaderEnv,
  loadPiperPhonemizeNode,
  phonemizeWithEspeak,
} from './espeak-phonemizer.js';

const require = createRequire(import.meta.url);

describe('piper-phonemize platform package resolution', () => {
  it('finds the installed platform package and updates the loader env', () => {
    const env = {};
    const { key, libDir } = applyPiperLoaderEnv(env);

    expect(libDir, 'the piper platform package was not resolved').toBeTruthy();
    expect(key).toBeTruthy();
    expect(existsSync(path.join(libDir, 'piper-phonemize.node'))).toBe(true);
    expect(String(env[key]).split(path.delimiter)[0]).toBe(libDir);
  });

  // Regression guard for #9893: packed @openchamber/web bundles piper-phonemize-node
  // under its own node_modules while installing the platform package beside @openchamber/web.
  // The wrapper's relative paths miss the hoisted platform package, so the loader must fall
  // back to resolving the platform package via Node module resolution and loading its .node addon.
  it('falls back to the resolved platform addon when the wrapper fails to find it', () => {
    const env = {};
    const expectedDir = applyPiperLoaderEnv({}).libDir;
    const dataDir = path.dirname(require.resolve('piper-phonemize-node/package.json'));

    const addon = loadPiperPhonemizeNode({
      env,
      requireWrapper: () => {
        throw new Error('Could not find piper-phonemize-node.');
      },
    });

    const key = Object.keys(env)[0];
    expect(String(env[key]).split(path.delimiter)[0]).toBe(expectedDir);
    expect(addon.initialize(dataDir)).toBeGreaterThan(0);
    const phonemes = addon.phonemize('hello world', 'en-us');
    expect(phonemes?.length).toBeGreaterThan(0);
  });

  it('reports all attempted loads when neither wrapper nor platform package is available', () => {
    expect(() =>
      loadPiperPhonemizeNode({
        env: {},
        platform: 'linux',
        arch: 'x64',
        requireWrapper: () => {
          throw new Error('Could not find piper-phonemize-node.');
        },
        resolvers: [
          {
            resolve: () => {
              throw new Error('MODULE_NOT_FOUND');
            },
          },
        ],
      }),
    ).toThrow(/piper-phonemize-linux-x64: platform package not installed/);
  });

  it('phonemizes English text with the bundled espeak-ng data', () => {
    const sentences = phonemizeWithEspeak('hello world', 'en-us');
    expect(sentences.length).toBeGreaterThan(0);
    expect(sentences[0].length).toBeGreaterThan(0);
  });
});
