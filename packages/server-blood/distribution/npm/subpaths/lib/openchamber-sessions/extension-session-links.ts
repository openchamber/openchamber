import { requestedGuestCapabilities } from '@openchamber/sdk';
import { findInstalledGuest, hasGuestFrame } from '../guests/catalog.js';
import { extensionsPersistPath } from '../guests/persist.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { asNonEmptyString } from '../shared/guards.js';
import { holdsPath, projectPathInPrimaryCheckout, toPathKey } from './project-paths.js';
import { buildExtensionLinksPatch, parseExtensionLinkOperation } from './session-linked-issues.js';
import { withSessionLocation } from './session-location-gate.js';
import type { SessionPayload } from './routes.js';
type Project = { path: string };
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/openchamber-sessions/extension-session-links.js';
type Options = Parameters<typeof API.createExtensionSessionLinks>[0];
const allowed = binding<(guest: Awaited<ReturnType<typeof findInstalledGuest>>, storageId: string,
  framed: typeof hasGuestFrame, capabilities: typeof requestedGuestCapabilities) => boolean>('sessionRuntime.guest');
const archived = binding<(id: string, directory: string, rows: Awaited<ReturnType<Options['listWorktreeArchives']>>,
  root: string, projects: Project[], key: typeof toPathKey, holds: typeof holdsPath,
  resolve: typeof projectPathInPrimaryCheckout) => string | null>('sessionRuntime.archivedProject');
export const createExtensionSessionLinks: typeof API.createExtensionSessionLinks = deps => {
  const outside = () => new OpenChamberControlError('Session is not in this project.', 404);
  const isChat = (candidate: string) => deps.chatsRoot !== null && holdsPath(toPathKey(deps.chatsRoot), toPathKey(candidate));

  const archivedCheckoutProject = async (id: string, targetDirectory: string, frameProject: string, projects: Project[]) => {
    const [archives, primary] = await Promise.all([
      deps.listWorktreeArchives(frameProject).catch(() => []),
      deps.resolvePrimaryWorktreeRoot(frameProject).catch(() => null),
    ]);
    if (!primary) return null;
    return archived(id, targetDirectory, archives, primary.root, projects, toPathKey, holdsPath, projectPathInPrimaryCheckout);
  };
  const assertSessionInFrameProject = async (id: string, frameDirectory: string) => {
    const target = await deps.readSession(id);
    const targetDirectory = target?.location?.directory;
    if (!target || !targetDirectory) throw outside();
    const projects = await deps.readProjects();
    const [frame, targetPath] = await Promise.all([
      deps.validateDirectoryPath(frameDirectory),
      deps.validateDirectoryPath(targetDirectory),
    ]);
    if (!frame.ok || isChat(frame.directory) || isChat(targetDirectory)) throw outside();
    const frameProject = await deps.registeredProjectPathFor(frame.directory, projects);
    if (!frameProject) throw outside();
    const targetProject = targetPath.ok
      ? !isChat(targetPath.directory) && await deps.registeredProjectPathFor(targetPath.directory, projects)
      : target.time.archived && await archivedCheckoutProject(id, targetDirectory, frameProject, projects);
    if (targetProject !== frameProject) throw outside();
    return targetDirectory;
  };

  const assertLocationSettled = async (id: string, checkedDirectory: string) => {
    if (await deps.hasPendingMove(id)) throw outside();
    const latest = await deps.readSession(id);
    if (latest?.location?.directory !== checkedDirectory) throw outside();
  };

  return async (id: string, payload: SessionPayload) => {
    const parsed = parseExtensionLinkOperation(payload);
    if (!parsed.success) throw new OpenChamberControlError('Invalid extension link operation.', 400);
    if (!deps.dataDir) throw new OpenChamberControlError('Extension links are unavailable.', 503);
    const operation = parsed.data;
    const { id: guestId, storageId, frameDirectory } = operation.extension;
    const guest = await findInstalledGuest(guestId, extensionsPersistPath(deps.dataDir));
    if (!allowed(guest, storageId, hasGuestFrame, requestedGuestCapabilities)) {
      throw new OpenChamberControlError('Extension is unavailable.', 403);
    }
    const directory = asNonEmptyString(payload.directory) || '';
    const write = async () => {
      const { metadata } = await deps.updateMetadata(id, (current) => {
        const patch = buildExtensionLinksPatch(current, operation, { sessionId: id, storageId });
        if (!patch && operation.operation === 'unlink') {
          throw new OpenChamberControlError('No link from this extension matches that URL.', 404);
        }
        return patch;
      }, directory);
      return { metadata };
    };
    if (frameDirectory === undefined) return write();
    return withSessionLocation(id, async () => {
      await assertLocationSettled(id, await assertSessionInFrameProject(id, frameDirectory));
      return write();
    });
  };
};
