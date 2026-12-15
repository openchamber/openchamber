type ListGit = (args: string[], options: { timeoutMs: number; maxBuffer: number }) => Promise<{ ok: boolean; stdout: string }>;

export const listedEntries = (listing: string) => listing.split('\0').filter(Boolean).map((record) => ({ mode: record.slice(0, 6), path: record.slice(record.indexOf('\t') + 1) }));

export const isInstallableSkillDir = (dir: string, windowsNames = true) => dir.split('/').every((part) => (
  part && part !== '.' && part !== '..' && !part.startsWith('-')
  && !/[\0\r\n]/.test(part)
  && (!windowsNames || !/[\\:]/.test(part))
  && (process.platform !== 'win32' || !/[. ]$/.test(part))
));

export async function skillDirRefusals(git: ListGit, repoDir: string, dirs: string[], tree?: { listing: string; subpath: string }) {
  const options = { timeoutMs: 30_000, maxBuffer: 64 * 1024 * 1024 };
  const flag = async (name: string) => (await git(['-C', repoDir, 'config', '--bool', name], options)).stdout.trim() === 'true';
  const ignoreCase = await flag('core.ignoreCase');
  const precompose = await flag('core.precomposeUnicode');
  const normalize = (value: string) => (precompose || process.platform === 'darwin' ? value.normalize('NFC') : value);
  const foldPath = (value: string) => normalize(ignoreCase ? normalize(value).toLowerCase().toUpperCase().toLowerCase() : value);
  const pathspec = (dir: string) => `:(literal${ignoreCase ? ',icase' : ''})${dir}`;
  const chunks: string[][] = [];
  for (const dir of tree ? [] : dirs) {
    const last = chunks.at(-1);
    if (last && [...last, dir].map(pathspec).join(' ').length < 8_000) last.push(dir);
    else chunks.push([dir]);
  }
  const listings = tree ? [tree.listing] : [];
  const refusals = new Map<string, string>();
  for (const chunk of chunks) {
    const listed = await git(['-C', repoDir, 'ls-files', '-s', '-z', '--', ...chunk.map(pathspec)], options);
    if (listed.ok) listings.push(listed.stdout);
    else chunk.forEach((dir) => refusals.set(dir, 'Failed to read SKILL.md'));
  }
  const subpathParts = tree && (ignoreCase || precompose) ? tree.subpath.split('/').filter(Boolean) : [];
  for (let depth = 1; depth <= subpathParts.length; depth += 1) {
    const prefix = subpathParts.slice(0, depth).join('/');
    const parent = subpathParts.slice(0, depth - 1).join('/');
    const siblings = await git(['-C', repoDir, 'ls-tree', '-z', '--name-only', 'HEAD', ...(parent ? ['--', `:(literal)${parent}/`] : [])], options);
    if (!siblings.ok) dirs.forEach((dir) => refusals.set(dir, 'Failed to read SKILL.md'));
    for (const twin of siblings.stdout.split('\0').filter((name) => name !== prefix && foldPath(name) === foldPath(prefix))) {
      const listed = await git(['-C', repoDir, 'ls-tree', '-r', '-z', 'HEAD', '--', `:(literal)${twin}`], options);
      if (listed.ok) listings.push(listed.stdout);
      else dirs.forEach((dir) => refusals.set(dir, 'Failed to read SKILL.md'));
    }
  }
  const spellings = new Map<string, string>();
  const twinned = new Set<string>();
  const spell = (raw: string) => {
    const key = foldPath(raw);
    const known = spellings.get(key);
    if (known === undefined) spellings.set(key, raw);
    else if (known !== raw) key.split('/').forEach((_, index, parts) => twinned.add(parts.slice(0, index + 1).join('/')));
    return key;
  };
  const owned = new Map(dirs.map((dir): [string, ReturnType<typeof listedEntries>] => [spell(dir), []]));
  for (const entry of listings.flatMap(listedEntries)) {
    const parts = entry.path.split('/');
    for (let depth = 1; depth <= parts.length; depth += 1) {
      owned.get(spell(parts.slice(0, depth).join('/')))?.push(entry);
    }
  }
  for (const dir of dirs) {
    if (refusals.has(dir)) continue;
    const own = owned.get(foldPath(dir)) ?? [];
    if (own.some((entry) => entry.mode === '120000')) refusals.set(dir, 'Symlinks are not supported in skills');
    else if (precompose && dir.normalize('NFC') !== dir) refusals.set(dir, 'Selected skill path is not a plain directory');
    else if (!own.some((entry) => /^100(?:644|755)$/.test(entry.mode) && entry.path === `${dir}/SKILL.md`)) refusals.set(dir, 'SKILL.md not found in selected directory');
    else if (twinned.has(foldPath(dir))) refusals.set(dir, 'Selected skill path is not a plain directory');
  }
  return refusals;
}
