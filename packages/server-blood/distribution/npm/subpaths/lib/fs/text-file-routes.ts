import { mount, problem, field, text } from '../../fs-boundary.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { containedPath, containedWritePath } from './workspace-target.js';
import { createTextFileWriter, DanglingLinkError, FileExistsError } from './text-write.js';
import { EncodingChangedError, UnencodableCharacterError, UnknownEncodingError } from './text-encoding.js';
import type * as contract from '../../../contracts/lib/fs/text-file-routes.js';
import type { Request, Response } from '../shared/http-contracts.js';

export const registerTextFileRoutes: typeof contract.registerTextFileRoutes = (app, deps) => {
  const { fsPromises, path, resolveWorkspaceTarget, isOsPermissionError, sendOsPermissionDenied } = deps;
  const files = createTextFileWriter(fsPromises);
  const enqueue = createKeyedSerializer<string>();
  const handler = (create: boolean) => async (req: Request, res: Response) => {
    const file = text(field(req.body, 'path'));
    if (!file) return problem(res, 400, 'Path is required');
    const content = create ? '' : field(req.body, 'content');
    if (typeof content !== 'string') return problem(res, 400, 'Content is required');
    return enqueue(file, async () => {
      try {
        const target = await resolveWorkspaceTarget(req, file);
        if (!target.ok) return problem(res, 400, target.error);
        const name = await (create ? containedPath : containedWritePath)(target, deps);
        if (!name) return problem(res, 403, 'Access denied');
        await fsPromises.mkdir(path.dirname(name), { recursive: true });
        if (create) await files.create(name);
        else {
          const enc = field(req.body, 'encoding');
          await files.write(name, content, enc === 'utf-8' || enc === 'windows-1252' || enc === 'unknown' ? enc : undefined);
        }
        return res.json({ success: true, path: target.resolved });
      } catch (error) {
        if (create && error instanceof FileExistsError) return problem(res, 409, 'File already exists', 'already-exists');
        if (!create) {
          if (error instanceof DanglingLinkError) return problem(res, 403, 'Access denied');
          if (error instanceof EncodingChangedError) return problem(res, 409, error.message, 'encoding-changed');
          if (error instanceof UnknownEncodingError) return problem(res, 422, error.message, 'unknown-encoding');
          if (error instanceof UnencodableCharacterError) return res.status(422).json({
            error: error.message, reason: 'unencodable', encoding: error.encoding, character: error.character,
          });
        }
        if (isOsPermissionError(error)) return sendOsPermissionDenied(res, 'Access denied');
        const fallback = create ? 'Failed to create file' : 'Failed to write file';
        console.error(`${fallback}:`, error);
        return problem(res, 500, (error instanceof Error && error.message) || fallback);
      }
    });
  };
  mount(app, { write: handler(false), create: handler(true) });
};
