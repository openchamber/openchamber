import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import { SSH_CONNECT_CANCELLED_ERROR } from '@/lib/desktopSsh';
import { useDesktopSshStore } from './useDesktopSshStore';

describe('connecting an SSH instance from the store', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    useDesktopSshStore.setState({ error: null });
  });

  afterEach(() => {
    globalThis.window = originalWindow;
  });

  const shellFailingWith = (message: string) => {
    globalThis.window = Object.assign(Object.create(null), {
      __OPENCHAMBER_DESKTOP__: { invoke: async () => { throw new Error(message); } },
    });
  };

  const rejection = (work: Promise<void>) => work.then(() => null, (error: Error) => error);

  test('a cancelled connect still rejects but is not published as an error', async () => {
    shellFailingWith("Error invoking remote method 'openchamber:invoke': SshConnectCancelled: SSH connection cancelled");

    const failure = await rejection(useDesktopSshStore.getState().connect('ssh-1'));

    expect(failure?.message).toBe(SSH_CONNECT_CANCELLED_ERROR);
    expect(useDesktopSshStore.getState().error).toBeNull();
  });

  test('a failed connect rejects and is published as an error', async () => {
    const timedOut = "Error invoking remote method 'openchamber:invoke': Error: SSH ControlMaster connection timed out";
    shellFailingWith(timedOut);

    const failure = await rejection(useDesktopSshStore.getState().connect('ssh-1'));

    expect(failure?.message).toBe(timedOut);
    expect(useDesktopSshStore.getState().error).toBe(timedOut);
  });
});
