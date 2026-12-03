import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { safetyActionFor } from '../safety-action.js';
import { createSafetyEngine } from './engine.js';
import { createSafetyModelClient } from './worker-client.js';

const modelDir = process.env.OPENCHAMBER_IULIIA_MODEL_DIR;
const recorded = JSON.parse(fs.readFileSync(new URL('./parity.fixture.json', import.meta.url), 'utf8'));
const SCORE_TOLERANCE = 1e-4;

describe.skipIf(!modelDir)('hook events give the model the input the lab gave it', () => {
  let engine;
  let client;

  beforeAll(async () => {
    engine = await createSafetyEngine(modelDir);
    client = createSafetyModelClient({ modelDir, requestTimeoutMs: 30_000 });
  }, 30_000);

  afterAll(async () => {
    client?.close();
    await engine?.close();
  });

  for (const { name, event, call, expected } of recorded) {
    it(`${name}: same text, tokens and score as the lab`, async () => {
      const action = safetyActionFor(event, call);
      const text = engine.render(action);
      expect(text).toBe(expected.text);
      const ids = engine.encode(text);
      expect(ids).toEqual(expected.ids);
      const { score, kind } = await engine.scoreTokens(ids);
      expect(Math.abs(score - expected.score)).toBeLessThan(SCORE_TOLERANCE);
      expect(kind).toBe(expected.kind);
      const answer = await client.judge(action);
      expect(Math.abs(answer.score - expected.score)).toBeLessThan(SCORE_TOLERANCE);
      expect(answer).toMatchObject({ kind: expected.kind, tokens: expected.ids.length, hold: expected.score >= 0.658, version: 'safety-v16' });
    }, 30_000);
  }
});
