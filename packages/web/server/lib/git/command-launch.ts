// external: https://nodejs.org/api/child_process.html#child_processspawncommand-args-options Node escapes quotes as \", which cmd.exe reads as text, unless windowsVerbatimArguments is set; /s then strips only the outer pair.
const cmdArgs = (command: string) => ['/s', '/c', `"${command}"`];

export const worktreeCommandLaunch = (command: string, platform: NodeJS.Platform = process.platform) => (platform === 'win32'
  ? { file: 'cmd', args: cmdArgs(command), windowsVerbatimArguments: true }
  : { file: 'bash', args: ['-lc', command], windowsVerbatimArguments: false });

export const checkoutCommandLaunch = (command: string, platform: NodeJS.Platform, comSpec: string | undefined) => (platform === 'win32'
  ? { binary: comSpec || 'cmd.exe', args: ['/d', ...cmdArgs(command)], windowsVerbatimArguments: true }
  : { binary: '/bin/sh', args: ['-c', command], windowsVerbatimArguments: false });
