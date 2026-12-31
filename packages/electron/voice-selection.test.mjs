import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { saveVoiceSelection } from './voice-selection.mjs';

await import('../host-shared/register-sources.mjs');
const { mutateDesktopSettings } = await import('./settings-writer.mjs');

test('native recognition selection survives a settings reread and rejects unrelated edits', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'oc-voice-'));
  try {
    const file = path.join(dir, 'settings.json');
    const save = args => saveVoiceSelection(args, mutate => mutateDesktopSettings(file, mutate));
    await writeFile(file, '{"dictationEnabled":true}');
    for (const sttLocalModel of ['parakeet-uk-v3-int8', 'parakeet-tdt-0.6b-v3-Q8_0', 'whisper-large-v3-turbo-Q8_0']) {
      await save({ sttLocalModel });
      await assert.rejects(save({ sttLocalModel, dictationEnabled: false }));
      await assert.rejects(save({ sttLocalModel: '/not/a/model.gguf' }));
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { dictationEnabled: true, sttLocalModel });
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
