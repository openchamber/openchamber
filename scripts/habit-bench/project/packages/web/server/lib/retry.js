const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs `task` until it succeeds. Waits twice as long after every failure, up to `maxDelay`. */
export const retry = async (task, { attempts = 5, delay = 100, maxDelay = 2000 } = {}) => {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await task(attempt);
    } catch (error) {
      lastError = error;
      if (attempt < attempts - 1) await wait(Math.min(delay * 2 ** attempt, maxDelay));
    }
  }
  throw lastError;
};
