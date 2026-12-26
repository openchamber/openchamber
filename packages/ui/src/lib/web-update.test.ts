import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { installWebUpdate, reportedUnreachable, waitForUpdateApplied } from './web-update';
import { startIdleClock } from '@/test/idle-clock';

let restoreClock: () => void = () => undefined;
beforeEach(() => { restoreClock = startIdleClock(); });
afterEach(() => restoreClock());

describe('browser host updates', () => {
  test('keeps the native target version returned by the install request', async () => {
    const result = await installWebUpdate(async () => Response.json({
      success: true, updateOwner: 'electron-updater', version: '1.22.3', autoRestart: true,
    }));
    expect(result).toEqual({ success: true, autoRestart: true, target: { owner: 'electron', version: '1.22.3' } });
  });

  test('rejects a native success response without its target version', async () => {
    expect(await installWebUpdate(async () => Response.json({
      success: true, updateOwner: 'electron-updater',
    }))).toEqual({ success: false });
  });

  test('rejects malformed success instead of starting the reconnect loop', async () => {
    expect(await installWebUpdate(async () => Response.json({}))).toEqual({ success: false });
  });

  test('preserves the denied npm directory for localized update guidance', async () => {
    const error = "Can't write to /usr/local/bin.\nRun the update as root: sudo openchamber update";
    expect(await installWebUpdate(async () => Response.json({
      code: 'UPDATE_NPM_PERMISSION_DENIED', directory: '/usr/local/bin', error,
    }, { status: 409 }))).toEqual({ success: false, error, unwritableDirectory: '/usr/local/bin' });
  });

  test('tells a container refusal apart so the dialog can show the host steps', async () => {
    expect(await installWebUpdate(async () => Response.json({
      code: 'CONTAINER_UPDATE_MANUAL', error: 'Update it from the host',
    }, { status: 409 }))).toEqual({ success: false, error: 'Update it from the host', refusedInContainer: true });
  });

  test('keeps native polling on the web host route until the target is installed', async () => {
    let requests = 0;
    const result = await waitForUpdateApplied({ owner: 'electron', version: '1.22.3' }, '1.22.2', {
      intervalMs: 1, maxWaitMs: 1000,
      fetchUpdate: async (url, init) => {
        expect(url).toBe('/api/openchamber/update-check?appType=web&reportUsage=false&updateStatus=true');
        expect(init?.signal).toBeInstanceOf(AbortSignal);
        requests += 1;
        // The old package feed can say no update while native installation is
        // still pending. That does not prove the requested version is running.
        return Response.json({ available: false, currentVersion: requests === 1 ? '1.22.2' : '1.22.3' });
      },
    });
    expect(requests).toBe(2);
    expect(result).toEqual({ status: 'applied' });
  });

  test('reports a rejected native restart without treating it as a transient disconnect', async () => {
    const result = await waitForUpdateApplied({ owner: 'electron', version: '1.22.3' }, '1.22.2', {
      fetchUpdate: async () => Response.json({
        code: 'DESKTOP_UPDATE_RESTART_FAILED', error: 'Signature rejected',
      }, { status: 503 }),
    });
    expect(result).toEqual({ status: 'failed', error: 'Signature rejected' });
  });

  test('ends the wait when a command prevents the service restart', async () => {
    const error = 'Update installed. The server did not restart.';
    const result = await waitForUpdateApplied({ owner: 'package-manager' }, '1.22.2', {
      maxWaitMs: 100, intervalMs: 1,
      fetchUpdate: async () => Response.json({ code: 'UPDATE_RESTART_FAILED', error }, { status: 503 }),
    });
    expect(result).toEqual({ status: 'failed', error });
  });

  test('reports a failed package install with the version the restarted server still runs', async () => {
    let requests = 0;
    const result = await waitForUpdateApplied({ owner: 'package-manager' }, '1.22.2', {
      intervalMs: 1, maxWaitMs: 1000,
      fetchUpdate: async () => {
        requests += 1;
        // The server is down while the install runs, then comes back on the old version.
        if (requests === 1) throw new TypeError('Failed to fetch');
        return Response.json({ code: 'UPDATE_INSTALL_FAILED', error: 'Update failed', currentVersion: '1.22.2' }, { status: 503 });
      },
    });
    expect(result).toEqual({ status: 'install-failed', currentVersion: '1.22.2' });
  });

  test('does not accept authentication loss as native upgrade completion', async () => {
    const requests: string[] = [];
    const result = await waitForUpdateApplied({ owner: 'electron', version: '1.22.3' }, '1.22.2', {
      intervalMs: 1, maxWaitMs: 20,
      fetchUpdate: async (url) => {
        requests.push(String(url));
        return Response.json({ error: 'Unauthorized' }, { status: 401 });
      },
    });
    expect(result).toEqual({ status: 'timeout' });
    expect(requests).not.toContain('/health');
  });

  test('a blocked poll cannot extend the overall deadline', async () => {
    const result = await waitForUpdateApplied({ owner: 'electron', version: '1.22.3' }, '1.22.2', {
      maxWaitMs: 20,
      fetchUpdate: async (_url, init) => new Promise<Response>((_resolve, reject) => {
        // A real pending request keeps the event loop alive. AbortSignal.timeout does
        // not, and Bun on Windows then never fires it, so hold the loop until abort.
        const pending = setInterval(() => undefined, 1_000);
        init?.signal?.addEventListener('abort', () => {
          clearInterval(pending);
          reject(new Error('Timed out'));
        }, { once: true });
      }),
    });
    expect(result).toEqual({ status: 'timeout' });
  });

  test('preserves package-manager completion after a version change', async () => {
    const result = await waitForUpdateApplied({ owner: 'package-manager' }, '1.22.2', {
      fetchUpdate: async () => Response.json({ available: false, currentVersion: '1.22.3' }),
    });
    expect(result).toEqual({ status: 'applied' });
  });

  test('settles when the server went down and came back on the version it ran before', async () => {
    const answers = (down: () => Response) => {
      let requests = 0;
      return async () => {
        requests += 1;
        if (requests === 2) return down();
        return Response.json({ available: true, currentVersion: '1.22.2' });
      };
    };
    const refused = () => { throw new TypeError('Failed to fetch'); };
    const slow = () => { throw new DOMException('The operation timed out.', 'TimeoutError'); };
    const unreachable = () => Response.json({ code: 'node_unreachable', error: 'down' }, { status: 502 });
    const wait = (down: () => Response, wentDownWhen?: ReturnType<typeof reportedUnreachable>) =>
      waitForUpdateApplied({ owner: 'package-manager' }, '1.22.2', { intervalMs: 1, maxWaitMs: 200, fetchUpdate: answers(down), wentDownWhen });
    expect(await wait(refused)).toEqual({ status: 'unchanged', currentVersion: '1.22.2' });
    expect(await wait(slow)).toEqual({ status: 'timeout' });
    expect(await wait(unreachable, reportedUnreachable('node_unreachable'))).toEqual({ status: 'unchanged', currentVersion: '1.22.2' });
    expect(await wait(() => Response.json({ error: 'slow feed' }, { status: 500 }), reportedUnreachable('node_unreachable'))).toEqual({ status: 'timeout' });
  });
});
