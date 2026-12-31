type ActionQueue = {
  deadline: () => number;
  run: <T>(expiresAt: number | null, action: () => Promise<T>) => Promise<T>;
  afterWait: <T>(wait: Promise<T>) => Promise<T>;
};

export const createActionQueue = (): ActionQueue => {
  let tail: Promise<unknown> = Promise.resolve();
  let deadline = Infinity;

  const refuseExpired = () => {
    if (Date.now() >= deadline) throw new Error('The browser action did not start in time, so it was not run. Take a snapshot to see the page.');
  };

  return {
    deadline: () => deadline,
    run: (expiresAt, action) => {
      const next = tail.catch(() => undefined).then(async () => {
        deadline = expiresAt ?? Infinity;
        try {
          refuseExpired();
          return await action();
        } finally {
          deadline = Infinity;
        }
      });
      tail = next;
      return next;
    },
    afterWait: async (wait) => {
      const result = await wait;
      refuseExpired();
      return result;
    },
  };
};
