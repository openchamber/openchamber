import { describe, expect, test } from 'bun:test';
import type { DirectoryIdentity } from '@/lib/opencode/client';
import { findAddedProject, needsDirectoryIdentity } from './directoryExplorerIdentity';

const app = { id: 'app', path: '/home/me/app' };
const identities = (entries: Record<string, DirectoryIdentity>) => new Map(Object.entries(entries));

describe('findAddedProject', () => {
  test('a folder that differs only in case is another folder where the host keeps both', () => {
    const linux = identities({ '/home/me/app': { fileId: '1:10' }, '/home/me/App': { fileId: '1:11' } });
    expect(findAddedProject('/home/me/App/', [app], linux)).toBeNull();
    expect(findAddedProject('/home/me/app/', [app], linux)).toBe(app);
  });

  test('a new name that differs only in case is free where the added folder is identified', () => {
    expect(findAddedProject('/home/me/App', [app], identities({ '/home/me/app': { fileId: '1:10' } }))).toBeNull();
  });

  test('another spelling is the same project where the host opens the same folder', () => {
    const mac = identities({ '/home/me/app': { fileId: '1:10' }, '/home/me/App': { fileId: '1:10', realPath: '/home/me/App' } });
    expect(findAddedProject('/home/me/App', [app], mac)).toBe(app);
  });

  test('a link to an added project is that project', () => {
    expect(findAddedProject('/home/me/link', [app], identities({ '/home/me/link': { realPath: '/home/me/app' } }))).toBe(app);
  });

  test('without identities from the host the spelling decides, as before', () => {
    expect(findAddedProject('/home/me/App', [app], new Map())).toBe(app);
    expect(findAddedProject('/home/me/other', [app], new Map())).toBeNull();
  });
});

test('the host is asked only about a folder spelled like an added project', () => {
  expect(needsDirectoryIdentity('/home/me/App', [app], new Map())).toBe(true);
  expect(needsDirectoryIdentity('/home/me/app', [app], new Map())).toBe(false);
  expect(needsDirectoryIdentity('/home/me/new', [app], new Map())).toBe(false);
  expect(needsDirectoryIdentity('/home/me/App', [app], identities({ '/home/me/App': {} }))).toBe(false);
});
