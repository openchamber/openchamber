import { createDeltaHold } from './delta-hold.js';
import { createDeltaVisibility } from './delta-visibility.js';
import { parseSseEventEnvelope } from './protocol.js';
import { isJsonObject, isString } from './guards.js';

const STREAMED_PART_EVENT = /"type":\s*"session\.(?:text|reasoning|tool\.input)\.(?:started|delta|ended)"/;
const BLOCK_END = '\n\n';

export const createHeldSse = (write: (text: string) => void) => {
  const decoder = new TextDecoder();
  const visibilityOf = createDeltaVisibility();
  const blocks = new WeakMap<object, string>();
  let unfinished = '';
  let output: string[] | null = null;

  const send = (text: string) => {
    if (output) output.push(text);
    else write(text);
  };

  const hold = createDeltaHold({
    emit: ({ payload }) => {
      const original = isJsonObject(payload) ? blocks.get(payload) : undefined;
      send(original ?? `data: ${JSON.stringify(payload)}${BLOCK_END}`);
    },
  });

  const pushBlock = (block: string) => {
    const payload = STREAMED_PART_EVENT.test(block) ? parseSseEventEnvelope(block)?.payload : undefined;
    if (!isJsonObject(payload)) {
      hold.flush();
      send(block);
      return;
    }
    blocks.set(payload, block);
    hold.push({ payload }, visibilityOf(payload));
  };

  return {
    push(chunk: string | Uint8Array) {
      const searchFrom = Math.max(0, unfinished.length - 1);
      unfinished += isString(chunk) ? chunk : decoder.decode(chunk, { stream: true });
      if (!unfinished.includes(BLOCK_END, searchFrom)) return;
      output = [];
      let start = 0;
      for (let end = unfinished.indexOf(BLOCK_END); end !== -1; end = unfinished.indexOf(BLOCK_END, start)) {
        pushBlock(unfinished.slice(start, end + BLOCK_END.length));
        start = end + BLOCK_END.length;
      }
      unfinished = unfinished.slice(start);
      const ready = output.join('');
      output = null;
      if (ready) write(ready);
    },
    end() {
      hold.flush();
      if (unfinished) write(unfinished);
      unfinished = '';
    },
  };
};
