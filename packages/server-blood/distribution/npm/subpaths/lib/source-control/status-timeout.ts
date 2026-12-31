export async function withStatusTimeout<T>(promise: Promise<T>, label: string) {
  const timeoutMs = 12_000;
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`${label} timed out after ${timeoutMs}ms`);
      reject(Object.assign(error, { code: 'ETIMEDOUT' }));
    }, timeoutMs);
    timer.unref?.();
  });
  try {
    return await Promise.race([promise, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
