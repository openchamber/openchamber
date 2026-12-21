import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { classifyCheckResult, createRunCheckCommand, withCheckContext } from './run-check.js';

const result = (fields) => ({ command: 'check', success: fields.exitCode === 0, capturedBytes: 0, ...fields });

describe('the check before a scheduled run', () => {
  it('cuts long output and says so, so a huge listing cannot crowd out the prompt', () => {
    const outcome = classifyCheckResult(result({ exitCode: 0, stdout: 'x'.repeat(9_000) }));
    expect(outcome.kind).toBe('run');
    expect(outcome.context).toHaveLength(8_000 + '\n[output cut off]'.length);
    expect(outcome.context.endsWith('[output cut off]')).toBe(true);
  });

  it('reports a check that never finished as an error', () => {
    expect(classifyCheckResult(result({ exitCode: undefined, error: 'Command timed out after 60000ms' })))
      .toEqual({ kind: 'error', reason: 'The check did not finish: Command timed out after 60000ms' });
  });

  it('hands cmd.exe the command line the way Node does for a shell, so quoted paths survive', async () => {
    const launches = [];
    const spawn = (file, args, options) => {
      launches.push({ file, args, verbatim: options.windowsVerbatimArguments });
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      queueMicrotask(() => child.emit('close', 0));
      return child;
    };
    const run = createRunCheckCommand({ spawn, buildEnv: async () => ({}), platform: 'win32', comSpec: 'C:\\Windows\\system32\\cmd.exe' });
    await run('type "C:\\My Files\\todo.txt"', 'C:\\repo');
    expect(launches).toEqual([{ file: 'C:\\Windows\\system32\\cmd.exe', args: ['/d /s /c', '"type "C:\\My Files\\todo.txt""'], verbatim: true }]);
  });

  it('fences output that has backticks of its own so the prompt keeps it whole', () => {
    expect(withCheckContext('Fix it', 'see ```code``` here'))
      .toBe('Fix it\n\nOutput of this task\'s check command:\n\n````\nsee ```code``` here\n````');
  });
});
