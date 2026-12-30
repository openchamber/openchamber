import { afterEach, expect, spyOn, test } from 'bun:test';
import { useUIStore } from '@/stores/useUIStore';
import { openStaticToolFile, openStaticToolImage } from './staticToolDetails';

const root = '/nodes/a1b2c3d4e5f6';
const directory = `${root}/home/u/repo`;
const spies: Array<{ mockRestore(): void }> = [];
afterEach(() => spies.splice(0).forEach((spy) => spy.mockRestore()));

test('a file or image of a session on another machine opens on that machine', () => {
    const open = spyOn(useUIStore.getState(), 'openContextFile').mockImplementation(() => {});
    const openAtLine = spyOn(useUIStore.getState(), 'openContextFileAtLine').mockImplementation(() => {});
    spies.push(open, openAtLine);
    const outside = `${root}/home/u/skills/x/SKILL.md`;
    for (const [path, expected] of [
        ['/home/u/skills/x/SKILL.md', outside],
        [outside, outside],
        ['src/a.ts', `${directory}/src/a.ts`],
    ]) {
        openStaticToolFile(directory, null, null, path);
        expect(open.mock.calls.at(-1)?.[1]).toBe(expected);
        openStaticToolFile(directory, null, null, path, 5);
        expect(openAtLine.mock.calls.at(-1)?.[1]).toBe(expected);
        openStaticToolImage(directory, path);
        expect(open.mock.calls.at(-1)?.[1]).toBe(expected);
    }
});
