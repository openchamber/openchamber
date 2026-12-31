import { binding } from '../../native.js';
import type * as Activity from '../../../contracts/lib/session-assist/activity.js';

export const STARTED = 'started in background';
export const readBackgroundResult = binding<typeof Activity.readBackgroundResult>('core.backgroundResult');
const patterns = {
  paths: /[\\/]/,
  program: /^(?!-)[\w./@+-]{1,60}$/,
  silent: /^(?:cd|echo|printf|export|set|sleep|true|fi|done)$/,
  subcommand: /^[a-z][a-z:-]{0,15}$/,
  script: /^[\w./-]{1,60}\.(?:js|mjs|cjs|ts|mts|tsx|py|sh|rb|pl|sql)$/,
  flag: /^(?:-[A-Za-z]|--[a-z][a-z-]*)$/,
  redirect: /\d?>.*$/s,
  target: /(?:^|[^\d&])>>?\s*([\w./-]{1,60})/,
  env: /^(?:\w+=\S*\s+(?:§\s+)?)+/,
  space: /\s+/,
  steps: /&&|\|\||[;|&\n]/,
  sequential: /[;|\n]/,
  alternative: /(?<!&)&(?!&)|\|\|/,
};
const heredoc = /^([^#'"\\`$(<]*)<<[ \t]*(['"])(\w+)\2(?=[ \t\n;|&>])([^#'"\\`$(<\n]*)\n(?:[\s\S]*?\n)??\3(?:\n|$)/;
const quoted = /\\[\s\S]|\$'(?:\\[\s\S]|[^'\\])*'|'[^']*'|"(?:\\[\s\S]|[^"\\])*"|(?<=^|[\s;|&(])#[^\n]*/g;
function tokenize(command: string) {
  const body = command.replace(heredoc, '$1$4\n');
  const [direct = ''] = body.split(/[$<>](?:\\\n)*\(|`/, 1);
  const raw = direct.replace(quoted, token => token[0] === '#' || token === '\\\n' ? '' : ' § ').replace(/\d?>&\d|&>/g, '');
  const chain = raw.replace(/(?:<<|['"\\])[\s\S]*$/, '');
  return { chain: chain.trim(), partial: direct !== body || raw !== chain };
}
const read = binding<(content: readonly Activity.AssistContentPart[], parse: typeof tokenize, rules: typeof patterns) =>
  ReturnType<typeof Activity.readActivity>>('core.readActivity');
export const readActivity: typeof Activity.readActivity = content => read(content, tokenize, patterns);
export const renderActivity = binding<typeof Activity.renderActivity>('core.renderActivity');
