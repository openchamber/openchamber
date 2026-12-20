import { describe, expect, test } from 'bun:test';
import { createHubProjects } from './hub-projects.js';

const setup = (initial) => {
  const state = { paths: initial, reads: 0, announced: 0 };
  const hubProjects = createHubProjects({
    readPaths: async () => [...state.paths],
    readProjects: async () => { state.reads += 1; return [...state.paths]; },
    onChange: async () => { state.announced += 1; },
    now: () => 1_000,
  });
  return { state, hubProjects };
};

describe('hub projects', () => {
  test('a project added on the hub is read at once and announced to the windows', async () => {
    const { state, hubProjects } = setup(['/home/me/site']);
    await hubProjects.projectsSaved();
    expect(await hubProjects.read()).toEqual(['/home/me/site']);

    state.paths = ['/home/me/site', '/home/me/billing'];
    await hubProjects.projectsSaved();

    expect(state.announced).toBe(2);
    expect(await hubProjects.read()).toEqual(['/home/me/site', '/home/me/billing']);
  });

  test('a save that keeps the same folders, in any order, announces nothing and reads nothing again', async () => {
    const { state, hubProjects } = setup(['/home/me/site', '/home/me/billing']);
    await hubProjects.projectsSaved();
    await hubProjects.read();

    state.paths = ['/home/me/billing', '/home/me/site'];
    await hubProjects.projectsSaved();
    await hubProjects.read();

    expect(state).toMatchObject({ announced: 1, reads: 1 });
  });

  test('a read already running when a project is added does not bring the old list back', async () => {
    const lists = [];
    const paths = ['/home/me/site'];
    const hubProjects = createHubProjects({
      readPaths: async () => [...paths],
      readProjects: () => new Promise((resolve) => { lists.push(resolve); }),
      onChange: async () => {},
      now: () => 1_000,
    });
    const before = hubProjects.read();
    paths.push('/home/me/billing');
    await hubProjects.projectsSaved();
    lists[0](['/home/me/site']);
    await before;

    const after = hubProjects.read();
    lists[1]([...paths]);
    expect(await after).toEqual(['/home/me/site', '/home/me/billing']);
  });
});
