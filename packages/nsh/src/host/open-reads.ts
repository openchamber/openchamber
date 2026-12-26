const out = new Set<{ read: number }>();
const watchers = new Set<() => void>();
let started = 0;
let lastFailed = 0;

const changed = () => { for (const look of [...watchers]) look(); };

const FROM_THE_INTERNET = /\/(models-metadata|release-notes|upgrade-status|update-check|updates\/check)\b/;
const PLUGINS = /\/api\/plugin(\?|$)/;
const NO_PLUGINS_YET = /"data":\s*\[\]/;
const ASKS_AGAIN_WITHIN_MS = 40;

function beginRead(read: number): (failed: boolean) => void {
  const open = { read };
  out.add(open);
  changed();
  return (failed) => {
    if (failed) lastFailed = Math.max(lastFailed, read);
    out.delete(open);
    changed();
  };
}

function countBody(response: Response, read: number, path: string): Response {
  const counted = <Body>(take: () => Promise<Body>) => () => {
    const end = beginRead(read);
    const body = take();
    body.then((value) => {
      if (PLUGINS.test(path) && NO_PLUGINS_YET.test(String(value))) setTimeout(() => end(false), ASKS_AGAIN_WITHIN_MS);
      else end(false);
    }, () => end(true));
    return body;
  };
  const copy = response.clone.bind(response);
  response.json = counted(response.json.bind(response));
  response.text = counted(response.text.bind(response));
  response.blob = counted(response.blob.bind(response));
  response.arrayBuffer = counted(response.arrayBuffer.bind(response));
  response.clone = () => countBody(copy(), read, path);
  return response;
}

export function trackRead<T>(path: string, answer: Promise<T>): Promise<T> {
  if (FROM_THE_INTERNET.test(path)) return answer;
  const read = ++started;
  const end = beginRead(read);
  answer.then((result) => {
    end(result instanceof Response && !result.ok);
    if (result instanceof Response) countBody(result, read, path);
  }, () => end(true));
  return answer;
}

export const readMark = () => started;

const QUIET_TURNS = 3;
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

export function whenReadsSettle(mark: number | null, limit: number, done: (answered: boolean) => void): () => void {
  let quiet: ReturnType<typeof setTimeout> | undefined;
  let longest: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(quiet);
    clearTimeout(longest);
    watchers.delete(look);
    requestAnimationFrame(() => setTimeout(() => {
      waits.delete(stop);
      release();
    }));
  };
  const waiting = () => mark !== null && [...out].some(({ read }) => read > mark);
  const finish = () => {
    stop();
    done(!waiting() && (mark === null || lastFailed <= mark));
  };
  const settle = (turns: number) => {
    quiet = setTimeout(() => (turns > 1 ? settle(turns - 1) : finish()));
  };
  const look = () => {
    clearTimeout(quiet);
    if (!waiting()) settle(QUIET_TURNS);
  };
  const afterMount = (turns: number) => {
    if (stopped) return;
    if (mark === null || started === mark) return turns > 0 ? queueMicrotask(() => afterMount(turns - 1)) : finish();
    watchers.add(look);
    longest = setTimeout(finish, limit);
    look();
  };
  queueMicrotask(() => afterMount(MOUNT_TURNS));
  waits.add(stop);
  return stop;
}
