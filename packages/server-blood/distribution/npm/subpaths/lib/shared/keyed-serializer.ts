export function createKeyedSerializer<Key = string>() {
  const tails = new Map<Key, Promise<void>>();
  return function serialize<Result>(key: Key, task: () => Promise<Result>) {
    const result = (tails.get(key) ?? Promise.resolve()).then(task);
    const done = result.then(() => undefined, () => undefined);
    tails.set(key, done);
    void done.then(() => {
      if (tails.get(key) === done) tails.delete(key);
    });
    return result;
  };
}
