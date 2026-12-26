export type RoutedSessionAnswer = { state: "exists"; directory: string | null } | { state: "missing" } | { state: "failed" };

type RoutedSessionSource = {
  read: (sessionId: string) => Promise<string | null>;
  isNotFound: (error: Error) => boolean;
  loadList: () => Promise<boolean>;
  listedDirectory: (sessionId: string) => string | null | undefined;
  captureServer: () => () => boolean;
};

type RoutedSessionCheck = { sessionId: string; sameServer: () => boolean; mayGuess: boolean; answer: RoutedSessionAnswer | null };

async function askForSession(source: RoutedSessionSource, sessionId: string): Promise<RoutedSessionAnswer> {
  try {
    return { state: "exists", directory: await source.read(sessionId) };
  } catch (error) {
    if (!(error instanceof Error) || !source.isNotFound(error)) return { state: "failed" };
  }
  const loaded = await source.loadList().catch(() => false);
  const directory = source.listedDirectory(sessionId);
  if (directory !== undefined) return { state: "exists", directory };
  return { state: loaded ? "missing" : "failed" };
}

export function createRoutedSessionCheck(source: RoutedSessionSource, onAnswer: (sessionId: string, answer: RoutedSessionAnswer) => void) {
  let current: RoutedSessionCheck | null = null;
  const start = (sessionId: string, mayGuess: boolean) => {
    const check: RoutedSessionCheck = { sessionId, sameServer: source.captureServer(), mayGuess, answer: null };
    current = check;
    void askForSession(source, sessionId).then((answer) => {
      if (current !== check || !check.sameServer()) return;
      check.answer = answer;
      if (answer.state === "failed") check.mayGuess = true;
      onAnswer(sessionId, answer);
    });
    return check;
  };
  return {
    of(sessionId: string): { answer: RoutedSessionAnswer | null; mayGuess: boolean } {
      const known = current?.sessionId === sessionId && current.sameServer() ? current : null;
      if (!known) return start(sessionId, false);
      return known.answer?.state === "failed" ? start(sessionId, true) : known;
    },
    stop() {
      current = null;
    },
  };
}
