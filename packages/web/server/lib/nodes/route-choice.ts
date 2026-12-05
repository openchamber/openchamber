export const RELAY_HEADSTART_MS = 1_500;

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

export async function chooseRoute<Route extends { kind: string }, Result>({ routes, probe, includeRelay, headstart = waitHeadstart }: {
  routes: readonly Route[];
  probe: (route: Route, index: number) => Promise<Result>;
  includeRelay: boolean;
  headstart?: (() => Promise<void>) | undefined;
}): Promise<RouteChoice<Route, Result>> {
  const candidates = routes.map((route, index) => ({ route, index }));
  const direct = candidates.filter((candidate) => candidate.route.kind !== 'relay');
  const relay = includeRelay ? candidates.find((candidate) => candidate.route.kind === 'relay') ?? null : null;
  const failures: RouteFailure<Route>[] = [];

  const attempt = (candidate: { route: Route; index: number }): Promise<Outcome<Result>> => probe(candidate.route, candidate.index).then(
    (result) => ({ ok: true, result }),
    (error) => ({ ok: false, error: error instanceof Error ? error : new Error(String(error)) }),
  );

  const directChain = async (): Promise<RouteWinner<Route, Result> | null> => {
    const started = direct.map((candidate) => ({ candidate, outcome: attempt(candidate) }));
    for (const { candidate, outcome } of started) {
      const settled = await outcome;
      if (settled.ok) return { ...candidate, result: settled.result };
      failures.push({ ...candidate, error: settled.error });
    }
    return null;
  };

  if (!relay) return { winner: await directChain(), failures };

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
    void directChain().then((winner) => {
      directDone = true;
      if (winner) finish(winner);
      else if (!relayStarted) startRelay();
      else if (relayFailed) finish(null);
    });
  });
}
