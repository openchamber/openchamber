const generations = new Map<string, number>();

export const phoneAccountGeneration = (accountId: string): number => generations.get(accountId) ?? 0;

export const phoneAccountGenerations = (): ((accountId: string) => number) => {
  const taken = new Map(generations);
  return (accountId) => taken.get(accountId) ?? 0;
};

export const invalidatePhoneAccountPages = (accountId: string): void => {
  generations.set(accountId, phoneAccountGeneration(accountId) + 1);
};

const leaving = new Map<string, number>();

export const isPhoneAccountLeaving = (accountId: string): boolean => (leaving.get(accountId) ?? 0) > 0;

export const markPhoneAccountLeaving = (accountId: string): (() => void) => {
  leaving.set(accountId, (leaving.get(accountId) ?? 0) + 1);
  invalidatePhoneAccountPages(accountId);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const left = (leaving.get(accountId) ?? 1) - 1;
    if (left > 0) leaving.set(accountId, left);
    else leaving.delete(accountId);
  };
};
