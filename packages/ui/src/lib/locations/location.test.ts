import { describe, expect, test } from 'bun:test';
import { createProjectIdFromPath } from '@/lib/projectId';
import { directoryKeyOn, isSameUpstream, locationOf, machinePathOf, machineProjectOf, remoteDirectoryHeaders, upstreamKeyOf } from './location';

const ID = 'a1b2c3d4e5f6';
const node = locationOf(`/nodes/${ID}`);

describe('machine directory keys', () => {
  test('a POSIX machine path round-trips through its key', () => {
    const key = directoryKeyOn(node, '/Users/b/projects/x');
    expect(key).toBe(`/nodes/${ID}/Users/b/projects/x`);
    expect(locationOf(key)).toEqual({ kind: 'node', directory: key, path: '/Users/b/projects/x', nodeId: ID });
    expect(machinePathOf(key)).toBe('/Users/b/projects/x');
  });

  test('a Windows machine path keeps its drive letter and loses the slash before it on the way back', () => {
    const key = directoryKeyOn(node, 'C:\\Users\\x');
    expect(key).toBe(`/nodes/${ID}/C:/Users/x`);
    expect(machinePathOf(key)).toBe('C:/Users/x');
    expect(machinePathOf(`/nodes/${ID}/D:`)).toBe('D:');
  });

  test("a machine's project is found from any folder of that machine, and from no other computer", () => {
    const path = `/nodes/${ID}/home/me/app`;
    const id = createProjectIdFromPath(path);
    expect(machineProjectOf(id, path)).toEqual({ id, path });
    expect(machineProjectOf(id, `/nodes/${ID}/home/me/.wt/app-fix`)).toEqual({ id, path });
    expect(machineProjectOf(id, '/nodes/0f0f0f0f0f0f/home/me/app')).toBeNull();
    expect(machineProjectOf(id, '/home/me/app')).toBeNull();
    expect(machineProjectOf(createProjectIdFromPath('/home/me/app'), path)).toBeNull();
  });

  test('a percent sign in a file name passes through unchanged and is encoded once in the routing header', () => {
    const key = directoryKeyOn(node, '/srv/100% done/a%20b.txt');
    expect(machinePathOf(key)).toBe('/srv/100% done/a%20b.txt');
    expect(remoteDirectoryHeaders(key)).toEqual({
      'x-opencode-directory': encodeURIComponent(key),
      'x-opencode-directory-encoding': 'uri',
    });
  });

  test('a key with no trailing segments names the machine root', () => {
    expect(locationOf(`/nodes/${ID}`)).toEqual({ kind: 'node', directory: `/nodes/${ID}`, path: '/', nodeId: ID });
    expect(upstreamKeyOf(`/nodes/${ID}/repo`)).toBe(`node:${ID}`);
    expect(isSameUpstream(`/nodes/${ID}/a`, `/nodes/${ID}/b`)).toBe(true);
    expect(isSameUpstream(`/nodes/${ID}/a`, '/a')).toBe(false);
  });

  test('look-alike directories stay local', () => {
    for (const directory of [`/nodesX/${ID}/repo`, '/nodes/notahex12345/repo', `/nodes/${ID.toUpperCase()}/repo`, `/nodes/${ID}x/repo`, `/home/nodes/${ID}/repo`]) {
      expect(locationOf(directory).kind).toBe('local');
      expect(remoteDirectoryHeaders(directory)).toBeNull();
      expect(machinePathOf(directory)).toBe(directory);
    }
  });

  test('a local location turns a path into itself', () => {
    expect(directoryKeyOn(locationOf('/repo'), '/repo/src')).toBe('/repo/src');
  });
});
