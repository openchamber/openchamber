import { patchLinePath } from '../../host-shared/lib/git/patch-paths.js';

export const extractPatchTargetPath = (patch: string): string | null => {
  const lines = patch.split(/\r?\n/);
  const firstHunk = lines.findIndex((line) => line.startsWith('@@ '));
  if (firstHunk === -1 || lines.filter((line) => line.startsWith('diff --git ')).length > 1) return null;
  const header = lines.slice(0, firstHunk);
  const targets = new Set<string>();
  for (const line of header) {
    if (!line.startsWith('--- ') && !line.startsWith('+++ ')) continue;
    if (line === '--- /dev/null' || line === '+++ /dev/null') continue;
    const name = patchLinePath(line);
    if (!name) return null;
    targets.add(name.replace(/^[ab]\//, ''));
  }
  return targets.size === 1 ? targets.values().next().value ?? null : null;
};
