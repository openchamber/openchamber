import { binding } from '../../native.js';
import type { RouteChoice, RouteFailure, RouteWinner, chooseRoute as Choose } from '../../../contracts/lib/nodes/route-choice.js';
export type { RouteChoice, RouteFailure, RouteWinner };

export const RELAY_HEADSTART_MS = 1500;
export const waitHeadstart = (ms = RELAY_HEADSTART_MS) => new Promise<void>(resolve => {
  setTimeout(resolve, ms).unref?.();
});
type Candidate<R> = { route: R; index: number };
type Outcome<V> = { ok: true; result: V } | { ok: false; error: Error };
type Direct<R, V> = { pending: Set<number>; best: RouteWinner<R, V> | null; failures: RouteFailure<R>[]; waiting: boolean };
const candidates = binding<<R>(routes: readonly R[], relay: boolean) => {
  direct: Candidate<R>[]; relay: Candidate<R> | null;
}>('spaces.candidates');
const settle = binding<<R, V>(state: Direct<R, V>, item: Candidate<R>, result: Outcome<V>) =>
  'finish' | 'wait' | 'preference'>('spaces.settle');

export async function chooseRoute<R extends { kind: string }, V>({
  routes, probe, includeRelay, headstart = waitHeadstart, preference = () => waitHeadstart(150),
}: Parameters<typeof Choose<R, V>>[0]): Promise<RouteChoice<R, V>> {
  const { direct, relay } = candidates(routes, includeRelay);
  const failures: RouteFailure<R>[] = [];
  const attempt = ({ route, index }: Candidate<R>): Promise<Outcome<V>> => probe(route, index).then(
    result => ({ ok: true, result }),
    error => ({ ok: false, error: error instanceof Error ? error : new Error(String(error)) }),
  );
  const first = () => new Promise<RouteWinner<R, V> | null>(resolve => {
    const state: Direct<R, V> = { pending: new Set(direct.map(item => item.index)), best: null, failures, waiting: false };
    let done = false;
    const finish = () => { done = true; resolve(state.best); };
    if (!direct.length) finish();
    for (const item of direct) {
      void attempt(item).then(outcome => {
        if (done) return;
        const action = settle(state, item, outcome);
        if (action === 'finish') finish();
        if (action === 'preference') void preference().then(finish);
      });
    }
  });
  if (!relay) return { winner: await first(), failures };
  return new Promise(resolve => {
    let done = false;
    let directDone = !direct.length;
    let remote: 'idle' | 'pending' | 'failed' = 'idle';
    const finish = (winner: RouteWinner<R, V> | null) => {
      if (done) return;
      done = true;
      resolve({ winner, failures: failures.slice() });
    };
    const start = () => {
      if (done || remote !== 'idle') return;
      remote = 'pending';
      void attempt(relay).then(outcome => {
        if (done) return;
        if (outcome.ok) return finish({ ...relay, result: outcome.result });
        failures.push({ ...relay, error: outcome.error });
        remote = 'failed';
        if (directDone) finish(null);
      });
    };
    if (directDone) return start();
    void headstart().then(start);
    void first().then(winner => {
      directDone = true;
      if (winner || remote === 'failed') finish(winner);
      else start();
    });
  });
}
