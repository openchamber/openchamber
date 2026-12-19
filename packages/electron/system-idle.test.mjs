import { describe, expect, test, vi } from 'bun:test';
import { attachSystemIdleMonitor, readSystemIdleState } from './system-idle.mjs';

const createPowerMonitor = (idleState = 'active') => {
  const listeners = new Map();
  let currentState = idleState;
  return {
    listeners,
    setState: (next) => { currentState = next; },
    getSystemIdleState: () => currentState,
    on: (event, listener) => listeners.set(event, listener),
  };
};

describe('readSystemIdleState', () => {
  test('queries the fixed 60 second threshold and reports the state', () => {
    const getSystemIdleState = vi.fn(() => 'active');
    const result = readSystemIdleState({ getSystemIdleState });
    expect(result).toEqual({ state: 'active', active: true });
    expect(getSystemIdleState).toHaveBeenCalledWith(60);
  });

  test('reports every known state and treats an unexpected one as unknown', () => {
    expect(readSystemIdleState({ getSystemIdleState: () => 'idle' })).toEqual({ state: 'idle', active: false });
    expect(readSystemIdleState({ getSystemIdleState: () => 'locked' })).toEqual({ state: 'locked', active: false });
    expect(readSystemIdleState({ getSystemIdleState: () => 'unknown' })).toEqual({ state: 'unknown', active: false });
    expect(readSystemIdleState({ getSystemIdleState: () => 'awake' })).toEqual({ state: 'unknown', active: false });
  });

  test('stays unknown when the monitor is missing or throws', () => {
    expect(readSystemIdleState(undefined)).toEqual({ state: 'unknown', active: false });
    expect(readSystemIdleState({})).toEqual({ state: 'unknown', active: false });
    expect(readSystemIdleState({ getSystemIdleState: () => { throw new Error('no power monitor'); } })).toEqual({ state: 'unknown', active: false });
  });
});

describe('attachSystemIdleMonitor', () => {
  test('announces suspend and resumes, and runs the update callbacks', () => {
    const powerMonitor = createPowerMonitor();
    const emitToAllWindows = vi.fn();
    const onSuspend = vi.fn();
    const onResume = vi.fn();
    attachSystemIdleMonitor({ powerMonitor, emitToAllWindows, onSuspend, onResume });

    powerMonitor.listeners.get('suspend')();
    expect(emitToAllWindows).toHaveBeenCalledWith('openchamber:system-idle-state', { state: 'locked', active: false, reason: 'suspend' });
    expect(onSuspend).toHaveBeenCalledTimes(1);

    powerMonitor.setState('locked');
    powerMonitor.listeners.get('resume')();
    expect(emitToAllWindows).toHaveBeenCalledWith('openchamber:system-resume', { timestamp: expect.any(Number) });
    expect(emitToAllWindows).toHaveBeenCalledWith('openchamber:system-idle-state', { state: 'locked', active: false, reason: 'resume' });
    expect(onResume).toHaveBeenCalledTimes(1);

    powerMonitor.setState('active');
    powerMonitor.listeners.get('resume')();
    expect(emitToAllWindows).toHaveBeenCalledWith('openchamber:system-idle-state', { state: 'active', active: true, reason: 'resume' });
  });

  test('announces screen lock and unlock', () => {
    const powerMonitor = createPowerMonitor();
    const emitToAllWindows = vi.fn();
    attachSystemIdleMonitor({ powerMonitor, emitToAllWindows });

    powerMonitor.listeners.get('lock-screen')();
    powerMonitor.listeners.get('unlock-screen')();

    expect(emitToAllWindows.mock.calls).toEqual([
      ['openchamber:system-idle-state', { state: 'locked', active: false, reason: 'lock-screen' }],
      ['openchamber:system-idle-state', { state: 'active', active: true, reason: 'unlock-screen' }],
    ]);
  });

  test('does nothing without a monitor that can subscribe', () => {
    expect(() => attachSystemIdleMonitor({ powerMonitor: null, emitToAllWindows: () => {} })).not.toThrow();
    expect(() => attachSystemIdleMonitor({})).not.toThrow();
    expect(() => attachSystemIdleMonitor({ powerMonitor: { on: 'not-a-function' }, emitToAllWindows: () => {} })).not.toThrow();
  });
});