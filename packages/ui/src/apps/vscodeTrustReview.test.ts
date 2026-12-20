import { describe, expect, test } from 'bun:test';

import { requestVSCodeTrustReview, subscribeVSCodeTrustReview } from './vscodeTrustReview';

const listen = () => {
  const reviewed: string[] = [];
  const stop = subscribeVSCodeTrustReview((directory) => {
    reviewed.push(directory);
  });
  return { reviewed, stop };
};

const forgetWaitingReview = () => listen().stop();

describe('a folder trust review asked for from VS Code', () => {
  test('reaches the panel in the spelling its projects use', () => {
    forgetWaitingReview();
    const { reviewed, stop } = listen();

    requestVSCodeTrustReview({ directory: 'c:\\work\\repo' });

    expect(reviewed).toEqual(['C:/work/repo']);
    stop();
  });

  test('waits for a panel that is still loading and is shown once', () => {
    forgetWaitingReview();
    requestVSCodeTrustReview({ directory: '/work/repo' });

    const first = listen();
    expect(first.reviewed).toEqual(['/work/repo']);
    first.stop();

    const second = listen();
    expect(second.reviewed).toEqual([]);
    second.stop();
  });
});
