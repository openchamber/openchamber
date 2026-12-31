import { z } from 'zod';
import { findExecutableOnPath } from '../tunnels/executable-search.js';
import { openWindowsFolder, selectInWindowsExplorer } from './windows-shell-open.js';
import { mount, problem, field, text } from '../../fs-boundary.js';
import type * as contract from '../../../contracts/lib/fs/reveal-routes.js';

const info = z.object({ code: z.string().optional(), message: z.string().optional() });
export const registerRevealRoutes: typeof contract.registerRevealRoutes = (app, {
  platform, fsPromises, spawn, path, sendOsPermissionDenied,
}) => {
  function launch(program: string, args: string[]) {
    return new Promise<void>((resolve, reject) => {
      try {
        const child = spawn(program, args, { windowsHide: true, stdio: 'ignore', detached: true });
        function spawned() {
          child.removeListener('error', failed);
          child.unref();
          resolve();
        }
        function failed(cause: Error) {
          child.removeListener('spawn', spawned);
          reject(new Error('Failed to launch file browser', { cause }));
        }
        child.once('error', failed);
        child.once('spawn', spawned);
      } catch (cause) { reject(new Error('Failed to launch file browser', { cause })); }
    });
  }
  mount(app, {
    async reveal(_req, res) {
      if (platform === 'darwin') {
        const owner = await fsPromises.stat('/dev/console').catch(() => null);
        const uid = process.getuid?.();
        return res.json({ fileManager: uid && owner?.uid === uid ? 'finder' : null });
      }
      if (platform === 'win32') {
        const session = process.env.SESSIONNAME?.toLowerCase();
        return res.json({ fileManager: session && session !== 'services' ? 'explorer' : null });
      }
      const display = process.env.DISPLAY || process.env.WAYLAND_DISPLAY;
      return res.json({ fileManager: display && findExecutableOnPath('xdg-open', { platform }) ? 'other' : null });
    },
    async launch(req, res) {
      const target = text(field(req.body, 'path'));
      if (!target) return problem(res, 400, 'Path is required');
      try {
        const file = path.resolve(target);
        await fsPromises.access(file);
        const dir = (await fsPromises.stat(file)).isDirectory();
        if (platform === 'win32') await (dir ? openWindowsFolder : selectInWindowsExplorer)(spawn, file);
        else if (platform === 'darwin') await launch('open', dir ? [file] : ['-R', file]);
        else await launch('xdg-open', [dir ? file : path.dirname(file)]);
        return res.json({ success: true, path: file });
      } catch (error) {
        const failure = info.safeParse(error).data;
        if (failure?.code === 'ENOENT') return problem(res, 404, 'Path not found');
        if (failure?.code === 'EACCES' || failure?.code === 'EPERM') return sendOsPermissionDenied(res, 'Access to path denied');
        console.error('Failed to reveal path:', error);
        return problem(res, 500, failure?.message || 'Failed to reveal path');
      }
    },
  });
};
