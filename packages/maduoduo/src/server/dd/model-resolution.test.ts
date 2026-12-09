import { describe, expect, it } from 'bun:test';
import { resolveTaskModel } from './model-resolution.js';

describe('resolveTaskModel', () => {
  it('prefers an explicit per-session override', () => {
    expect(resolveTaskModel({
      sessionOverride: 'p/override',
      sessionCurrentModel: 'p/session',
      openChamberDefault: 'p/global',
    })).toBe('p/override');
  });

  it('keeps the session model when continuing a session', () => {
    expect(resolveTaskModel({
      sessionOverride: '',
      sessionCurrentModel: 'p/session',
      openChamberDefault: 'p/global',
    })).toBe('p/session');
  });

  it('falls back to the OpenChamber default for a new task with no model', () => {
    expect(resolveTaskModel({
      sessionCurrentModel: '',
      openChamberDefault: 'p/global',
    })).toBe('p/global');
  });

  it('returns empty when nothing is configured', () => {
    expect(resolveTaskModel({})).toBe('');
    expect(resolveTaskModel({ sessionOverride: '  ', openChamberDefault: '' })).toBe('');
  });
});
