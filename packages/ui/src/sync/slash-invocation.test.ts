import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { directoryEnvironment } from '@/stores/test-support/directoryEnvironment';

const environment = directoryEnvironment({ home: '/workspace', fakeTimers: false });
const projectPath = '/workspace/slash-project';

let skillsResponse: () => object = () => ({ skills: [] });

environment.respond(async (url) => {
  if (url.pathname.startsWith('/api/config/skills')) return Response.json(skillsResponse());
  if (url.pathname === '/api/config') return Response.json([]);
  if (url.pathname === '/api/fs/home') return Response.json({ home: '/workspace', chatsRoot: '/workspace/chats' });
  throw new Error(`Unexpected request: ${url}`);
});

const { useProjectsStore } = await import('@/stores/useProjectsStore');
useProjectsStore.setState({ projects: [{ id: 'project', path: projectPath }], activeProjectId: 'project' });

const { opencodeClient } = await import('@/lib/opencode/client');
const { invalidateSkillsLoadCache, useSkillsStore } = await import('@/stores/useSkillsStore');
const { useCommandsStore } = await import('@/stores/useCommandsStore');
const { parseLeadingSlash, resolveSlashInvocationForDirectory } = await import('./slash-invocation');

const liveCommands: Awaited<ReturnType<typeof opencodeClient.listCommands>> = [{ name: 'reflect' }];
const listCommands = spyOn(opencodeClient, 'listCommands').mockImplementation(async () => liveCommands);
afterAll(() => listCommands.mockRestore());

const skill = (name: string) => ({ name, path: `${projectPath}/.agents/skills/${name}/SKILL.md`, scope: 'project', source: 'agents' });

const resolve = async (content: string) => {
  const parsed = parseLeadingSlash(content);
  if (!parsed) throw new Error('not a slash invocation');
  return resolveSlashInvocationForDirectory(parsed, projectPath);
};

describe('resolveSlashInvocationForDirectory with the real skills loader', () => {
  beforeEach(() => {
    invalidateSkillsLoadCache(projectPath);
    useCommandsStore.setState({ commands: [], commandsByDirectory: {} });
    useSkillsStore.setState({ skills: [], skillsByDirectory: {}, policiesByDirectory: {}, skillsCompleteByDirectory: {} });
  });

  test('a partial skills read does not let a case variant run a command', async () => {
    // OpenCode's own skills were unavailable, so an exact-case `Reflect` skill may be missing.
    skillsResponse = () => ({ skills: [], openCodeSkillsUnavailable: true });

    expect(await resolve('/Reflect Auth')).toEqual({ kind: 'none' });
    // Exact names still resolve from a partial read.
    expect(await resolve('/reflect Auth')).toMatchObject({ kind: 'command', exact: true });
  });

  test('a complete skills read lets a unique case variant resolve to the registered spelling', async () => {
    skillsResponse = () => ({ skills: [] });

    expect(await resolve('/Reflect Auth')).toMatchObject({ kind: 'command', command: { name: 'reflect' }, exact: false });
  });

  test('a complete read that lists an exact-case skill keeps it over the command variant', async () => {
    skillsResponse = () => ({ skills: [skill('Reflect')] });

    expect(await resolve('/Reflect Auth')).toMatchObject({ kind: 'skill', skill: { name: 'Reflect' }, exact: true });
  });

  test('a newline or tab does not end the command name', () => {
    expect(parseLeadingSlash('/reflect\nAuth')).toEqual({ name: 'reflect\nAuth', argumentsText: '', rest: '' });
    expect(parseLeadingSlash('/reflect\tAuth')).toEqual({ name: 'reflect\tAuth', argumentsText: '', rest: '' });
    expect(parseLeadingSlash('/reflect  Auth')).toEqual({ name: 'reflect', argumentsText: ' Auth', rest: '  Auth' });
  });
});
