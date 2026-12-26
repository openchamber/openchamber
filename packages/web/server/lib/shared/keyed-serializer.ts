export const createKeyedSerializer = <Key = string>() => {
  const pending = new Map<Key, Promise<void>>();

  return <Result>(key: Key, task: () => Promise<Result>): Promise<Result> => {
    const previous = pending.get(key) ?? Promise.resolve();
    const run = previous.then(task);
    const settled = run.then(() => {}, () => {});
    pending.set(key, settled);
    void settled.then(() => {
      if (pending.get(key) === settled) pending.delete(key);
    });
    return run;
  };
};
