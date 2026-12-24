const out = new Set<number>();
let started = 0;

const FROM_THE_INTERNET = /\/(release-notes|upgrade-status|update-check|updates\/check)\b/;

export function trackRead<T>(path: string, answer: Promise<T>): Promise<T> {
  if (FROM_THE_INTERNET.test(path)) return answer;
  const read = ++started;
  out.add(read);
  const end = () => { out.delete(read); };
  answer.then(end, end);
  return answer;
}

export const readMark = () => started;

export function whenReadsSettle(mark: number, limit: number, done: () => void): () => void {
  let since: number | null = null;
  let quiet = false;
  let frame: number;
  const look = () => {
    const now = performance.now();
    since ??= now;
    const waits = [...out].some((read) => read > mark);
    if (now - since < limit && (waits || (started > mark && !quiet))) {
      quiet = !waits;
      frame = requestAnimationFrame(look);
      return;
    }
    done();
  };
  frame = requestAnimationFrame(look);
  return () => cancelAnimationFrame(frame);
}
