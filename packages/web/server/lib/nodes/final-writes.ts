const pending = new Set<Promise<void>>();

export const trackFinalWrite = (write: Promise<void>) => {
  const settled = write.catch(() => undefined).finally(() => { pending.delete(settled); });
  pending.add(settled);
};

export const finalWritesSettled = async () => {
  await Promise.all([...pending]);
};
