import { directoryReachability, directoryUnreachableError } from './index.js';

export async function whileReachable<T>(directory: string, task: () => Promise<T>, {
  checkDirectory = directoryReachability.check, recheckMs = 3000,
} = {}) {
  async function check() {
    if (await checkDirectory(directory) === 'unreachable') throw directoryUnreachableError(directory);
  }
  await check();
  let closed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unavailable = new Promise<never>((_, reject) => {
    function schedule() {
      if (!closed) timer = setTimeout(() => { void check().then(schedule, reject); }, recheckMs);
    }
    schedule();
  });
  try {
    return await Promise.race([task(), unavailable]);
  } finally {
    closed = true;
    clearTimeout(timer);
  }
}
