const out = new Set<number>();
const watchers = new Set<() => void>();
let started = 0;

const changed = () => { for (const look of [...watchers]) look(); };

const FROM_THE_INTERNET = /\/(release-notes|upgrade-status|update-check|updates\/check)\b/;

export function trackRead<T>(path: string, answer: Promise<T>): Promise<T> {
  if (FROM_THE_INTERNET.test(path)) return answer;
  const read = ++started;
  out.add(read);
  changed();
  const end = () => { out.delete(read); changed(); };
  answer.then(end, end);
  return answer;
}

export const readMark = () => started;

const QUIET_MS = 32;

export function whenReadsSettle(mark: number, limit: number, done: () => void): () => void {
  let quiet: ReturnType<typeof setTimeout> | undefined;
  let longest: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    cancelAnimationFrame(frame);
    clearTimeout(quiet);
    clearTimeout(longest);
    watchers.delete(look);
  };
  const finish = () => {
    stop();
    done();
  };
  const look = () => {
    clearTimeout(quiet);
    if (![...out].some((read) => read > mark)) quiet = setTimeout(finish, QUIET_MS);
  };
  const frame = requestAnimationFrame(() => {
    if (started === mark) return finish();
    watchers.add(look);
    longest = setTimeout(finish, limit);
    look();
  });
  return stop;
}
