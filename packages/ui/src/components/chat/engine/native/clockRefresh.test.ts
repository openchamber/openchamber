import { beforeEach, expect, test } from 'bun:test';
import { ClockRefresh, onlyClockChanged } from './clockRefresh';
import type { NativeContext } from './types';

let idle: (() => void)[] = [];
let refreshed: string[] = [];
let commits = 0;

const createClocks = () => new ClockRefresh<string>((row) => refreshed.push(row), () => { commits += 1; }, (run) => {
    const job = () => run(1000);
    idle.push(job);
    return () => { idle = idle.filter((entry) => entry !== job); };
});
const flushIdle = () => { for (const job of idle.splice(0)) job(); };

const toolRows: NonNullable<NativeContext['toolRows']> = {
    runtime: null, mobileActions: null, openChatLink: () => {}, skillsByName: new Map(), themeVariant: 'dark', resolvePresentation: () => null, clockPaused: false,
};
const context: Parameters<typeof onlyClockChanged>[0] = { toolRows };

beforeEach(() => {
    idle = [];
    refreshed = [];
    commits = 0;
});

test('rows refresh in idle time and not in the task that asked', () => {
    createClocks().add(['a', 'b']);
    expect(refreshed).toEqual([]);
    flushIdle();
    expect(refreshed).toEqual(['a', 'b']);
    expect(commits).toBe(1);
    expect(idle).toHaveLength(0);
});

test('a row updated or released meanwhile is left out', () => {
    const clocks = createClocks();
    clocks.add(['a', 'b']);
    clocks.drop('a');
    flushIdle();
    expect(refreshed).toEqual(['b']);
});

test('a stopped refresh never touches its rows', () => {
    const clocks = createClocks();
    clocks.add(['a']);
    clocks.stop();
    flushIdle();
    expect(refreshed).toEqual([]);
});

test('only a paused clock counts as a clock change', () => {
    expect(onlyClockChanged(context, { toolRows: { ...toolRows, clockPaused: true } })).toBe(true);
    expect(onlyClockChanged(context, { toolRows: { ...toolRows, themeVariant: 'light' } })).toBe(false);
    expect(onlyClockChanged(context, { ...context, settings: { showToolFileIcons: true } })).toBe(false);
    expect(onlyClockChanged(context, {})).toBe(false);
});
