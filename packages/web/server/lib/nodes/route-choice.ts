export const RELAY_HEADSTART_MS = 1_500;
const ROUTE_PREFERENCE_MS = 150;

export interface RouteFailure<Route> {
  route: Route;
  index: number;
  error: Error;
}

export interface RouteWinner<Route, Result> {
  route: Route;
  index: number;
  result: Result;
}

export interface RouteChoice<Route, Result> {
  winner: RouteWinner<Route, Result> | null;
  failures: RouteFailure<Route>[];
}

type Outcome<Result> = { ok: true; result: Result } | { ok: false; error: Error };

export const waitHeadstart = (ms = RELAY_HEADSTART_MS) => new Promise<void>((resolve) => {
  setTimeout(resolve, ms).unref?.();
});

export async function chooseRoute<Route extends { kind: string }, Result>({ routes, probe, includeRelay, headstart = waitHeadstart, preference = () => waitHeadstart(ROUTE_PREFERENCE_MS) }: {
  routes: readonly Route[];
  probe: (route: Route, index: number) => Promise<Result>;
  includeRelay: boolean;
  headstart?: (() => Promise<void>) | undefined;
  preference?: () => Promise<void>;
}): Promise<RouteChoice<Route, Result>> {
  const candidates = routes.map((route, index) => ({ route, index }));
  const direct = candidates.filter((candidate) => candidate.route.kind !== 'relay');
  const relay = includeRelay ? candidates.find((candidate) => candidate.route.kind === 'relay') ?? null : null;
  const failures: RouteFailure<Route>[] = [];

  const attempt = (candidate: { route: Route; index: number }): Promise<Outcome<Result>> => probe(candidate.route, candidate.index).then(
    (result) => ({ ok: true, result }),
    (error) => ({ ok: false, error: error instanceof Error ? error : new Error(String(error)) }),
  );

  const firstDirect = () => new Promise<RouteWinner<Route, Result> | null>((resolve) => {
    const pending = new Set(direct.map(({ index }) => index));
    let best: RouteWinner<Route, Result> | null = null;
    let finished = false;
    let waitingForPreference = false;
    const finish = () => {
      finished = true;
      resolve(best);
    };
    if (pending.size === 0) finish();
    for (const candidate of direct) {
      void attempt(candidate).then((outcome) => {
        if (finished) return;
        pending.delete(candidate.index);
        if (outcome.ok) {
          if (!best || candidate.index < best.index) best = { ...candidate, result: outcome.result };
        } else {
          failures.push({ ...candidate, error: outcome.error });
        }
        const firstPending = pending.values().next().value;
        if (firstPending === undefined || (best && firstPending > best.index)) finish();
        else if (best && !waitingForPreference) {
          waitingForPreference = true;
          void preference().then(finish);
        }
      });
    }
  });

  if (!relay) return { winner: await firstDirect(), failures };

  return new Promise((resolve) => {
    let finished = false;
    let directDone = direct.length === 0;
    let relayStarted = false;
    let relayFailed = false;

    const finish = (winner: RouteWinner<Route, Result> | null) => {
      if (finished) return;
      finished = true;
      resolve({ winner, failures: [...failures] });
    };

    const startRelay = () => {
      if (relayStarted || finished) return;
      relayStarted = true;
      void attempt(relay).then((settled) => {
        if (finished) return;
        if (settled.ok) {
          finish({ ...relay, result: settled.result });
          return;
        }
        failures.push({ ...relay, error: settled.error });
        relayFailed = true;
        if (directDone) finish(null);
      });
    };

    if (directDone) {
      startRelay();
      return;
    }
    void headstart().then(startRelay);
    void firstDirect().then((winner) => {
      directDone = true;
      if (winner) finish(winner);
      else if (!relayStarted) startRelay();
      else if (relayFailed) finish(null);
    });
  });
}
