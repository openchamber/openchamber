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
const MOUNT_TURNS = 12;

const waits = new Set<() => void>();
const behind = new Set<() => void>();

const release = () => {
  if (waits.size > 0) return;
  for (const run of [...behind]) {
    behind.delete(run);
    run();
  }
};

export function afterPageShows(run: () => void): () => void {
  const once = () => run();
  behind.add(once);
  setTimeout(release);
  return () => { behind.delete(once); };
}

export function whenReadsSettle(mark: number, limit: number, done: () => void): () => void {
  let quiet: ReturnType<typeof setTimeout> | undefined;
  let longest: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    clearTimeout(quiet);
    clearTimeout(longest);
    watchers.delete(look);
    requestAnimationFrame(() => setTimeout(() => {
      waits.delete(stop);
      release();
    }));
  };
  const finish = () => {
    stop();
    done();
  };
  const look = () => {
    clearTimeout(quiet);
    if (![...out].some((read) => read > mark)) quiet = setTimeout(finish, QUIET_MS);
  };
  const afterMount = (turns: number) => {
    if (stopped) return;
    if (started === mark) return turns > 0 ? queueMicrotask(() => afterMount(turns - 1)) : finish();
    frame = requestAnimationFrame(() => {
      watchers.add(look);
      longest = setTimeout(finish, limit);
      look();
    });
  };
  queueMicrotask(() => afterMount(MOUNT_TURNS));
  waits.add(stop);
  return stop;
}
