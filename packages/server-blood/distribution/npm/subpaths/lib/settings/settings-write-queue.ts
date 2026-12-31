export function createSettingsWriteQueue<Document>(
  read: () => Promise<Document>,
  write: (value: Document) => Promise<void>,
  exclusive: <T>(run: () => Promise<T>) => Promise<T>,
) {
  let tail: Promise<unknown> = Promise.resolve();
  let count = 0;
  function enqueue<T>(job: () => Promise<T>) {
    count++;
    const result = tail.then(job).finally(() => { count--; });
    tail = result.catch(() => undefined);
    return result;
  }
  async function updateSettingsFromDisk<T extends Document>(mutate: (current: Document) => T | Promise<T>) {
    if (typeof mutate !== 'function') throw new TypeError('updateSettingsFromDisk needs a mutate function');
    return enqueue(() => exclusive(async () => {
      const initial = await read();
      const updated = await mutate(initial);
      if (updated !== initial) await write(updated);
      return updated;
    }));
  }
  return { enqueue, updateSettingsFromDisk, isIdle: () => !count };
}
