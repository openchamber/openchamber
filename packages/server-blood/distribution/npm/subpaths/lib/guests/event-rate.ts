import { binding } from '../../native.js';

export const SERVICE_EVENT_CHARS_PER_SECOND = 256_000;
export const createEventRate = binding<
  (max: { events: number; chars: number }, now: () => number) => (key: string, chars: number) => boolean
>('spaces.eventRate');
