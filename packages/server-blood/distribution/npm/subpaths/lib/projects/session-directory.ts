import { lstat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { z } from 'zod';
import { containsDirectory } from '../../project-contains.js';
import { withSessionLocation } from '../openchamber-sessions/session-location-gate.js';
import { OPENCODE_TRUST_REQUIRED } from '../opencode-trust/index.js';
import { isSpaceDirectory } from '../upstreams/remote-directory.js';
import { createProjectIdFromPath } from './project-id.js';
import type * as API from '../../../contracts/lib/projects/session-directory.js';

class TrustRequired extends Error {
  constructor(readonly directory: string) { super('Folder trust is required'); }
}
const text = z.string().trim().min(1);
const request = z.object({ directory: text, sessionId: text });
async function linkedRoot(path: string) {
  for (let folder = path; ; folder = dirname(folder)) {
    const marker = await lstat(join(folder, '.git')).catch(() => null);
    if (marker) return marker.isFile() ? folder : null;
    if (folder === dirname(folder)) return null;
  }
}
export const registerSessionProjectRoutes: typeof API.registerSessionProjectRoutes = (app, {
  openCodeTrust, validateDirectoryPath, resolveSessionDirectory, registerSessionProject, moveSession,
  linkedWorktreeRoot = linkedRoot, emitWorktreeChanged,
}) => {
  async function trusted(path: string) {
    const result = await openCodeTrust.assess(path, { fresh: true });
    if (!result.trusted) throw new TrustRequired(path);
    return result.assessment;
  }
  app.post('/api/projects/session-directory', async (req, res) => {
    const input = request.safeParse(req.body).data;
    if (!input || isSpaceDirectory(input.directory)) return res.status(400).json({ error: 'A host session directory is required' });
    const conflict = () => res.status(409).json({ error: 'The session directory changed' });
    const { sessionId } = input;
    try {
      const validated = await validateDirectoryPath(input.directory);
      if (!validated.ok) return res.status(400).json({ error: validated.error });
      const { directory } = validated;
      const recorded = await resolveSessionDirectory(sessionId);
      const move = recorded !== directory;
      if (move && (!recorded || (await validateDirectoryPath(recorded)).directory !== directory)) return conflict();
      await openCodeTrust.assess(directory, { fresh: true });
      const linked: string[] = [];
      const project = await registerSessionProject(async projects => {
        if (move && recorded) await trusted(recorded);
        const assessment = await trusted(directory);
        const match = projects.filter(item => containsDirectory(item.path, directory))
          .sort((a, b) => b.path.length - a.path.length)[0];
        if (match) return match;
        const root = assessment.repositoryKey !== assessment.directory && await linkedWorktreeRoot(directory);
        if (root) for (const entry of projects) {
          if (containsDirectory(root, entry.path)) continue;
          const found = await Promise.race([
            openCodeTrust.assess(entry.path).then(result => result.assessment, () => null),
            new Promise<null>(resolve => { setTimeout(resolve, 2000, null).unref?.(); }),
          ]);
          if (found?.repositoryKey !== assessment.repositoryKey) continue;
          linked.push(entry.path, directory);
          return entry;
        }
        return { id: createProjectIdFromPath(directory), path: directory, label: basename(directory) || directory,
          addedAt: Date.now(), lastOpenedAt: Date.now() };
      });
      if (move) {
        if (await resolveSessionDirectory(sessionId) !== recorded) return conflict();
        await withSessionLocation(sessionId, () => moveSession(sessionId, directory));
      }
      if (linked.length) emitWorktreeChanged?.({ directories: linked, at: Date.now() });
      return res.json({ project, directory });
    } catch (error) {
      if (error instanceof TrustRequired) return res.status(403).json({ code: OPENCODE_TRUST_REQUIRED, directory: error.directory });
      return res.status(503).json({ error: 'Session project could not be registered' });
    }
  });
};
