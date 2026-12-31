import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { checkoutCommandLaunch, worktreeCommandLaunch } from './command-launch.js';

describe('worktreeCommandLaunch', () => {
  it('hands cmd the command as written inside one outer pair of quotes', () => {
    expect(worktreeCommandLaunch('"C:\\My Tools\\setup.exe" --name "a b"', 'win32')).toEqual({
      file: 'cmd',
      args: ['/s', '/c', '""C:\\My Tools\\setup.exe" --name "a b""'],
      windowsVerbatimArguments: true,
    });
  });

  it('runs quoted programs, quoted arguments and chained commands, and reports their exit code', () => {
    const print = `"${process.execPath}" -p "process.argv.slice(1).join('|')"`;
    const checkoutLaunch = (command) => {
      const { binary, ...launch } = checkoutCommandLaunch(command, process.platform, process.env.ComSpec);
      return { file: binary, ...launch };
    };

    for (const launch of [worktreeCommandLaunch, checkoutLaunch]) {
      const run = (command) => {
        const { file, args, windowsVerbatimArguments } = launch(command);
        const { status, stdout } = spawnSync(file, args, { windowsVerbatimArguments, encoding: 'utf8', windowsHide: true });
        return { status, lines: stdout.trim().split(/\r?\n/) };
      };

      expect(run(`${print} "a b" c`)).toEqual({ status: 0, lines: ['a b|c'] });
      expect(run(`${print} one && ${print} "two three"`)).toEqual({ status: 0, lines: ['one', 'two three'] });
      expect(run('exit 3').status).toBe(3);
    }
  });
});
