import { expect, test } from 'bun:test';
import type { DesktopSshInstance } from '@/lib/desktopSsh';
import { desktopWindowControls } from './desktopWindowControls';

test('opens a disconnected SSH machine in its own window only after its connection is ready', async () => {
  const steps: string[] = [];
  let finished: Promise<void> = Promise.resolve();
  const ssh: DesktopSshInstance = {
    id: 'ssh-1',
    sshCommand: 'ssh build',
    sshParsed: { destination: 'build', args: [] },
    connectionTimeoutSec: 60,
    remoteOpenchamber: { mode: 'managed', keepRunning: true, bindHost: '127.0.0.1', installMethod: 'auto', uploadBundleOverSsh: false },
    localForward: { bindHost: '127.0.0.1' },
    auth: {},
    portForwards: [],
  };
  const controlsFor = desktopWindowControls({
    t: (key) => key,
    defaultHostId: null,
    currentHostId: 'local',
    probes: {},
    sshInstances: [ssh],
    sshStatuses: {},
    sshStateText: () => 'Not connected',
  }, {
    run: (work) => { finished = work; },
    connectSsh: async (id) => { steps.push(`connect ${id}`); },
    switchTo: async () => { steps.push('switch'); },
    openWindow: async (host) => { steps.push(`window ${host.id}`); },
    setDefault: () => undefined,
    edit: () => undefined,
    toggleSsh: () => undefined,
    remove: async () => undefined,
  });
  controlsFor({ id: 'ssh-1', label: 'build', url: 'http://127.0.0.1/' }).openWindow();
  await finished;
  expect(steps).toEqual(['connect ssh-1', 'window ssh-1']);
});
