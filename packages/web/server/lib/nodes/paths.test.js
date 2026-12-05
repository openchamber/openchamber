import { describe, expect, it } from 'vitest';

import { adaptEventPayload, adaptSessionRecord, createProjectIdFromKey, nodeKeyOf, parseNodeKey, refuseNodeDirectory } from './paths.js';

const NODE = 'a1b2c3d4e5f6';

const uiProjectId = (projectPath) => {
  const normalized = projectPath.replace(/\\/g, '/').replace(/\/+$/g, '').trim();
  const bytes = new TextEncoder().encode(normalized);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `path_${btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')}`;
};

describe('directory keys', () => {
  it('round-trips a POSIX path, the root and a path with percent signs', () => {
    for (const machinePath of ['/Users/me/project', '/', '/srv/100%/a%20b', '/tmp/ü ñ']) {
      const key = nodeKeyOf(NODE, machinePath);
      expect(key.startsWith(`/nodes/${NODE}`)).toBe(true);
      expect(parseNodeKey(key)).toEqual({ nodeId: NODE, path: machinePath });
    }
    expect(nodeKeyOf(NODE, '/srv/100%')).toBe(`/nodes/${NODE}/srv/100%`);
  });

  it('keeps a Windows drive path behind one slash and drops it on the way back', () => {
    expect(nodeKeyOf(NODE, 'C:/Users/x')).toBe(`/nodes/${NODE}/C:/Users/x`);
    expect(nodeKeyOf(NODE, 'C:\\Users\\x')).toBe(`/nodes/${NODE}/C:/Users/x`);
    expect(parseNodeKey(`/nodes/${NODE}/C:/Users/x`)).toEqual({ nodeId: NODE, path: 'C:/Users/x' });
    expect(parseNodeKey(`/nodes/${NODE}/C:`)).toEqual({ nodeId: NODE, path: 'C:' });
  });

  it('reads no key from a host path, a space path or a malformed id', () => {
    expect(parseNodeKey('/Users/me/nodes/a1b2c3d4e5f6')).toBeNull();
    expect(parseNodeKey('/spaces/a1b2c3d4e5f6/repo')).toBeNull();
    expect(parseNodeKey('/nodes/XYZ/repo')).toBeNull();
    expect(() => nodeKeyOf(NODE, 'relative/path')).toThrow();
  });

  it('has the host refuse a key before it looks at the disk', () => {
    expect(refuseNodeDirectory(`/nodes/${NODE}/x`)).toMatch(/another machine/);
    expect(refuseNodeDirectory('/nodes')).not.toBeNull();
    expect(refuseNodeDirectory('/Users/me/nodes')).toBeNull();
  });
});

describe('adaptSessionRecord', () => {
  it('turns the directories into keys and the project id into the UI\'s id of the key', () => {
    const record = { id: 's', title: 't', location: { directory: '/Users/me/p/sub', project: { id: 'remote-id', directory: '/Users/me/p', name: 'p' } } };
    const adapted = adaptSessionRecord(NODE, record);
    const projectKey = `/nodes/${NODE}/Users/me/p`;
    expect(adapted.location.directory).toBe(`/nodes/${NODE}/Users/me/p/sub`);
    expect(adapted.location.project).toEqual({ id: uiProjectId(projectKey), directory: projectKey, name: 'p' });
    expect(createProjectIdFromKey(projectKey)).toBe(uiProjectId(projectKey));
    expect(adapted.title).toBe('t');
    expect(record.location.directory).toBe('/Users/me/p/sub');
  });

  it('changes nothing else in an event, and keys the session carried in it', () => {
    const payload = { type: 'session.created', location: { directory: '/a' }, data: { sessionID: 's', location: { directory: '/a' }, title: `/nodes/${NODE}/a stays as text` } };
    const adapted = adaptEventPayload(NODE, payload);
    expect(adapted.location.directory).toBe(`/nodes/${NODE}/a`);
    expect(adapted.data.location.directory).toBe(`/nodes/${NODE}/a`);
    expect(adapted.data.title).toBe(payload.data.title);
  });
});
