import type { ChildProcess } from 'node:child_process';
import { z } from 'zod';
import type { Application, Response } from '../shared/http-contracts.js';
import { findExecutableOnPath } from '../tunnels/executable-search.js';
import type { FsRouteDependencies } from './routes.js';
import { openWindowsFolder, selectInWindowsExplorer } from './windows-shell-open.js';

type RevealDependencies = Pick<FsRouteDependencies, 'fsPromises' | 'path' | 'spawn'> & {
  platform: NodeJS.Platform;
  sendOsPermissionDenied: (res: Response, message: string) => Response;
};

const revealBody = z.object({ path: z.string().min(1) });
const osError = z.object({ code: z.string().optional(), message: z.string().optional() });

export function registerRevealRoutes(app: Application, { fsPromises, path, platform, spawn, sendOsPermissionDenied }: RevealDependencies) {
  const launch = (command: string, args: string[]) => new Promise<void>((resolve, reject) => {
    let child: ChildProcess;
    try {
      child = spawn(command, args, { windowsHide: true, stdio: 'ignore', detached: true });
    } catch (error) {
      reject(new Error('Failed to launch file browser', { cause: error }));
      return;
    }
    const onError = (error: Error) => {
      child.removeListener('spawn', onSpawn);
      reject(new Error('Failed to launch file browser', { cause: error }));
    };
    const onSpawn = () => {
      child.removeListener('error', onError);
      child.unref();
      resolve();
    };
    child.once('error', onError);
    child.once('spawn', onSpawn);
  });

  app.get('/api/fs/reveal', async (_req, res) => {
    if (platform === 'darwin') {
      const consoleUser = await fsPromises.stat('/dev/console').catch(() => null);
      const uid = process.getuid?.();
      return res.json({ fileManager: uid && consoleUser?.uid === uid ? 'finder' : null });
    }
    if (platform === 'win32') {
      const session = process.env.SESSIONNAME;
      return res.json({ fileManager: session && session.toLowerCase() !== 'services' ? 'explorer' : null });
    }
    const hasDisplay = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
    return res.json({ fileManager: hasDisplay && findExecutableOnPath('xdg-open', { platform }) ? 'other' : null });
  });

  app.post('/api/fs/reveal', async (req, res) => {
    const body = revealBody.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'Path is required' });

    try {
      const resolved = path.resolve(body.data.path.trim());
      await fsPromises.access(resolved);
      const directory = (await fsPromises.stat(resolved)).isDirectory();

      if (platform === 'darwin') {
        await launch('open', directory ? [resolved] : ['-R', resolved]);
      } else if (platform === 'win32') {
        if (directory) await openWindowsFolder(spawn, resolved);
        else await selectInWindowsExplorer(spawn, resolved);
      } else {
        await launch('xdg-open', [directory ? resolved : path.dirname(resolved)]);
      }

      return res.json({ success: true, path: resolved });
    } catch (error) {
      const parsed = osError.safeParse(error);
      const details = parsed.success ? parsed.data : null;
      if (details?.code === 'ENOENT') return res.status(404).json({ error: 'Path not found' });
      if (details?.code === 'EACCES' || details?.code === 'EPERM') {
        return sendOsPermissionDenied(res, 'Access to path denied');
      }
      console.error('Failed to reveal path:', error);
      return res.status(500).json({ error: details?.message || 'Failed to reveal path' });
    }
  });
}
