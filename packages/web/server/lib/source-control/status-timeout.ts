const STATUS_RESOLVE_TIMEOUT_MS = 12_000;

export const withStatusTimeout = async <Value>(promise: Promise<Value>, label: string) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error(`${label} timed out after ${STATUS_RESOLVE_TIMEOUT_MS}ms`), { code: 'ETIMEDOUT' }));
    }, STATUS_RESOLVE_TIMEOUT_MS);
    timer.unref?.();
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
};
