import { z } from 'zod';
import { binding } from '../../native.js';

export const failureStatus = z.object({ status: z.number().int() });
export class KeyedCallRefusal extends Error {}
const reflected = binding<(key: string | undefined, answers: (string | Buffer)[]) => boolean>('speech.echoes');
export function echoesKey(key: string | undefined, ...answers: (string | Buffer)[]) { return reflected(key, answers); }
export function keyedCallFailure(what: string, status: number | undefined) {
  console.warn(`[voice] ${what} failed`, { status: status ?? null });
  const reason = status === undefined ? 'could not be reached' : `answered ${status}`;
  return new Error(`${what} failed: the server ${reason}`);
}
export function keyedCallRefused(what: string) {
  console.warn(`[voice] ${what} refused: the answer was not one the server accepts`);
  return new KeyedCallRefusal(`${what} failed: the server's answer was not accepted`);
}
