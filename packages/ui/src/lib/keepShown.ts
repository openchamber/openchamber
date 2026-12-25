import { delay } from '@/lib/timing/delay';

export const REFRESH_RETRY_DELAYS_MS = [500, 2_000, 5_000, 15_000] as const;

export async function refreshShown<T>(
  read: () => Promise<T>,
  isCurrent: () => boolean,
  delays: readonly number[] = REFRESH_RETRY_DELAYS_MS,
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await read();
    } catch (error) {
      if (attempt >= delays.length || !isCurrent()) throw error;
      await delay(delays[attempt]);
      if (!isCurrent()) throw error;
    }
  }
}
