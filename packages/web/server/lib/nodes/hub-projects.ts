const HUB_PROJECTS_TTL_MS = 60_000;

export function createHubProjects<Project>({ readPaths, readProjects, onChange, now = Date.now }: {
  readPaths: () => Promise<string[]>;
  readProjects: () => Promise<Project[]>;
  onChange: () => Promise<void>;
  now?: () => number;
}) {
  let value: { at: number; data: Project[] } | null = null;
  let pending: Promise<Project[]> | null = null;
  let knownPaths: string | null = null;

  const read = () => {
    if (value && now() - value.at < HUB_PROJECTS_TTL_MS) return Promise.resolve(value.data);
    if (pending) return pending;
    const current: Promise<Project[]> = readProjects().then((data) => {
      if (pending === current) value = { at: now(), data };
      return data;
    }).finally(() => { if (pending === current) pending = null; });
    pending = current;
    return current;
  };

  const projectsSaved = async () => {
    const paths = JSON.stringify((await readPaths()).sort());
    if (paths === knownPaths) return;
    knownPaths = paths;
    value = null;
    pending = null;
    await onChange();
  };

  return { read, projectsSaved };
}
