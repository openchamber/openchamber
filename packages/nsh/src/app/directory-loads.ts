export type DirectoryLoads = {
  update: (runtime: string | null, directories: ReadonlySet<string>) => void;
  refresh: (directories: string[]) => void;
};

export function createDirectoryLoads(load: (directories: string[]) => Promise<boolean>): DirectoryLoads {
  let loaded: { runtime: string; directories: Set<string> } | null = null;
  let failed: { runtime: string; directories: Set<string> } | null = null;
  const refresh = (directories: string[]) => {
    const record = loaded;
    if (!record) return;
    for (const directory of directories) record.directories.add(directory);
    void load(directories).catch(() => false).then((ok) => {
      if (failed?.runtime !== record.runtime) failed = { runtime: record.runtime, directories: new Set() };
      for (const directory of directories) {
        if (ok) {
          failed.directories.delete(directory);
        } else {
          failed.directories.add(directory);
          record.directories.delete(directory);
        }
      }
    });
  };
  return {
    update: (runtime, directories) => {
      if (runtime === null) {
        loaded = null;
        return;
      }
      if (loaded?.runtime !== runtime) {
        loaded = { runtime, directories: new Set(directories) };
        const retry = failed?.runtime === runtime ? [...failed.directories].filter((directory) => directories.has(directory)) : [];
        if (retry.length) refresh(retry);
        return;
      }
      const record = loaded;
      const added = [...directories].filter((directory) => !record.directories.has(directory));
      record.directories = new Set(directories);
      if (added.length) refresh(added);
    },
    refresh,
  };
}

export type ConnectionReads = {
  next: (runtime: string) => "cached" | "full";
};

export function createConnectionReads(): ConnectionReads {
  const seen = new Set<string>();
  return {
    next: (runtime) => {
      if (seen.has(runtime)) return "full";
      seen.add(runtime);
      return "cached";
    },
  };
}
