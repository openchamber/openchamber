import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkOpenCodeFileWatching, forgetOpenCodeLaunchNotices, openCodeLaunchNotices } from './launch-notices.js';

const shortage = { missing: 'instances', limit: 128 };
const reported = () => openCodeLaunchNotices(false).openCodeWatchShortage;

describe('file watching of the managed OpenCode', () => {
  beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => {
    forgetOpenCodeLaunchNotices();
    vi.restoreAllMocks();
  });

  it('turns the watcher of the user\'s own OpenCode off and reports why while nothing is free', async () => {
    expect(await checkOpenCodeFileWatching({}, null, async () => shortage)).toEqual({ OPENCODE_FILEWATCHER_DISABLE: '1' });
    expect(reported()).toEqual(shortage);
    expect(openCodeLaunchNotices(true).openCodeWatchShortage).toBeNull();
    expect(await checkOpenCodeFileWatching({}, null, async () => null)).toEqual({});
    expect(reported()).toBeNull();
  });

  it('starts the bundled OpenCode, which guards itself, without waiting for the answer', async () => {
    const answer = Promise.withResolvers();
    expect(await checkOpenCodeFileWatching({}, 'bundled-server', () => answer.promise)).toEqual({});
    answer.resolve(shortage);
    await vi.waitFor(() => expect(reported()).toEqual(shortage));
  });

  it('stays quiet when the user turned the watcher off', async () => {
    const find = vi.fn(async () => shortage);
    expect(await checkOpenCodeFileWatching({ OPENCODE_DISABLE_FILEWATCHER: 'true' }, null, find)).toEqual({});
    expect(find).not.toHaveBeenCalled();
  });

  it('drops the answer for an OpenCode that has stopped meanwhile', async () => {
    const answer = Promise.withResolvers();
    const checked = checkOpenCodeFileWatching({}, null, () => answer.promise);
    forgetOpenCodeLaunchNotices();
    answer.resolve(shortage);
    await checked;
    expect(reported()).toBeNull();
  });
});
