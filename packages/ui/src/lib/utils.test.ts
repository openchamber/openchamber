import { describe, expect, test } from 'bun:test';
import { formatDirectoryName, formatPathForDisplay } from './utils';

const ID = 'a1b2c3d4e5f6';

describe('path formatting with machine keys', () => {
  test('strips the machine key before showing the path, home directory included', () => {
    expect(formatPathForDisplay(`/nodes/${ID}/home/me/app`, '/home/me')).toBe('~/app');
    expect(formatPathForDisplay(`/nodes/${ID}/Users/me/app`, '/Users/me')).toBe('~/app');
    expect(formatPathForDisplay(`/nodes/${ID}/C:/Users/me/app`, 'C:/Users/me')).toBe('~/app');
  });

  test('directory names come from the machine path, not the key', () => {
    expect(formatDirectoryName(`/nodes/${ID}/home/me/app`)).toBe('app');
    expect(formatDirectoryName(`/nodes/${ID}/C:/Users/me/app`)).toBe('app');
  });

  test('local paths keep their existing formatting', () => {
    expect(formatPathForDisplay('/home/me/app', '/home/me')).toBe('~/app');
    expect(formatDirectoryName('/home/me/app', '/home/me')).toBe('app');
  });
});
