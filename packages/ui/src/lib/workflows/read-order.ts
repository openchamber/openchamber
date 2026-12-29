export const createReadOrder = () => {
  let sequence = 0;
  let newest = new Map<string, number>();
  let settled = new Map<string, number>();
  return {
    begin: (key: string) => {
      sequence += 1;
      const request = sequence;
      const startedIn = settled;
      newest.set(key, request);
      return {
        isNewest: (): boolean => newest.get(key) === request,
        settle: (): boolean => {
          if (startedIn !== settled || (settled.get(key) ?? 0) > request) return false;
          settled.set(key, request);
          return true;
        },
      };
    },
    reset: (): void => {
      newest = new Map();
      settled = new Map();
    },
  };
};
