import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import type { Server } from 'node:http';

export function publishDockerHealthTarget(server: Server, targetPath?: string) {
  if (!targetPath) return;
  const instanceId = randomUUID();
  server.once('listening', () => {
    const socket = server.address();
    if (!socket || typeof socket === 'string') return;
    const { address, port } = socket;
    try {
      writeFileSync(targetPath, JSON.stringify({ address, port, instanceId }), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      console.warn('Could not publish the Docker health target:', error);
    }
  });
  return instanceId;
}
