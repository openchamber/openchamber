const writes = new Set<Promise<void>>();

export function trackFinalWrite(write: Promise<void>) {
  const completion = write.catch(() => undefined).finally(() => { writes.delete(completion); });
  writes.add(completion);
}

export async function finalWritesSettled() {
  await Promise.all([...writes]);
}
