export const createReadOrder = () => {
  let sequence = 0;
  let newest = new Map<string, number>();
  let settled = new Map<string, number>();
  let inFlight = new Map<string, number>();
  return {
    begin: (key: string) => {
      sequence += 1;
      const request = sequence;
      const startedIn = settled;
      newest.set(key, request);
      inFlight.set(key, request);
      const finish = () => {
        if (inFlight.get(key) === request) inFlight.delete(key);
      };
      return {
        isNewest: (): boolean => newest.get(key) === request,
        settle: (): boolean => {
          finish();
          if (startedIn !== settled || (settled.get(key) ?? 0) > request) return false;
          settled.set(key, request);
          return true;
        },
        fail: (): boolean => {
          finish();
          return newest.get(key) === request;
        },
      };
    },
    isReading: (key: string): boolean => inFlight.has(key),
    reset: (): void => {
      newest = new Map();
      settled = new Map();
      inFlight = new Map();
    },
  };
};
