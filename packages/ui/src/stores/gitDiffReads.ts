const inFlightByDirectory = new Map<string, Set<string>>();

export const inFlightDiffReads = (directoryKey: string): Set<string> => {
  const existing = inFlightByDirectory.get(directoryKey);
  if (existing) return existing;
  const created = new Set<string>();
  inFlightByDirectory.set(directoryKey, created);
  return created;
};

export const beginDiffRead = (directoryKey: string, filePath: string): (() => void) => {
  const inFlight = inFlightDiffReads(directoryKey);
  if (inFlight.has(filePath)) return () => {};
  inFlight.add(filePath);
  return () => {
    inFlight.delete(filePath);
  };
};

export const dropIdleDiffReads = (): void => {
  for (const [key, reads] of inFlightByDirectory) {
    if (reads.size === 0) inFlightByDirectory.delete(key);
  }
};
