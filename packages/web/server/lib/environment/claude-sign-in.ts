import path from 'node:path';

export type ClaudeSignIn = { command: string; shell?: 'powershell' } | { command: null };

const UNSAFE_IN_QUOTES = /['\u2018-\u201b\p{Cc}]/u;

export const claudeSignIn = (home: string | null, platform: NodeJS.Platform = process.platform): ClaudeSignIn => {
  const windows = platform === 'win32';
  if (home !== null && (!(windows ? path.win32 : path.posix).isAbsolute(home) || UNSAFE_IN_QUOTES.test(home))) return { command: null };
  if (windows) {
    return { command: `$env:CLAUDE_CONFIG_DIR = ${home === null ? '$null' : `'${home}'`}; claude auth login`, shell: 'powershell' };
  }
  return { command: `env ${home === null ? '-u CLAUDE_CONFIG_DIR' : `CLAUDE_CONFIG_DIR='${home}'`} claude auth login` };
};
