import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import type { SayTtsCapability } from '../../../contracts/lib/tts/capability-runtime.js';
export type { SayVoice, SayTtsCapability } from '../../../contracts/lib/tts/capability-runtime.js';

export async function detectSayTtsCapability(processLike: Pick<NodeJS.Process, 'platform'>): Promise<SayTtsCapability> {
  if (processLike.platform !== 'darwin') return { available: false, voices: [], reason: 'Not macOS' };
  try {
    const { stdout } = await promisify(exec)('say -v "?"');
    const voices = stdout.split('\n').flatMap(line => {
      const [, name, locale] = /^(.+?)\s+([a-zA-Z]{2}_[a-zA-Z0-9]{2,3})\s+#/.exec(line) ?? [];
      return name && locale ? [{ name: name.trim(), locale }] : [];
    });
    console.log(`macOS Say TTS available with ${voices.length} voices`);
    return { available: true, voices };
  } catch (error) {
    console.log('macOS Say TTS not available:', error instanceof Error ? error.message : undefined);
    return { available: false, voices: [], reason: 'say command not available' };
  }
}
