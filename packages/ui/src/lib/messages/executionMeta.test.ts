import { expect, test } from 'bun:test';

import { MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT } from './executionMeta';

test('the multi-run prompt refers to the message below', () => {
    expect(MULTIRUN_EXECUTION_FORK_PROMPT_META_TEXT).toContain('This message below');
});
