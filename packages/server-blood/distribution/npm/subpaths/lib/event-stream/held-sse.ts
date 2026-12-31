import { createDeltaVisibility } from './delta-visibility.js';
import { createDeltaHold } from './delta-hold.js';
import { isJsonObject } from './guards.js';
import { parseSseEventEnvelope } from './protocol.js';

const streamed = /"type":\s*"session\.(?:text|reasoning|tool\.input)\.(?:started|delta|ended)"/;

export function createHeldSse(write: (text: string) => void) {
  const decoder = new TextDecoder();
  const classify = createDeltaVisibility();
  const originals = new WeakMap<object, string>();
  let pending = '';
  let batch: string[] | undefined;
  function send(text: string) {
    if (batch) batch.push(text);
    else write(text);
  }
  const hold = createDeltaHold({
    emit({ payload }) {
      const original = isJsonObject(payload) ? originals.get(payload) : undefined;
      send(original ?? `data: ${JSON.stringify(payload)}\n\n`);
    },
  });
  return {
    push(chunk: string | Uint8Array) {
      const offset = Math.max(0, pending.length - 1);
      pending += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
      if (!pending.includes('\n\n', offset)) return;
      const blocks = pending.split('\n\n');
      pending = blocks.pop() ?? '';
      batch = [];
      for (const body of blocks) {
        const block = `${body}\n\n`;
        const payload = streamed.test(block) ? parseSseEventEnvelope(block)?.payload : undefined;
        if (isJsonObject(payload)) {
          originals.set(payload, block);
          hold.push({ payload }, classify(payload));
        } else {
          hold.flush();
          send(block);
        }
      }
      const text = batch.join('');
      batch = undefined;
      if (text) write(text);
    },
    end() {
      hold.flush();
      if (pending) write(pending);
      pending = '';
    },
  };
}
