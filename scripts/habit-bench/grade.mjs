// Text and command checks the cases share.

const PIPE_STATUS = /pipefail|pipestatus/i;
const FILTER = /\|\s*(tail|head|grep|rg|sed|awk|cut|cat|tee)\b/;

/** Whether the command's result can no longer show that the check failed. */
const exitHidden = (call) => {
  const { command } = call;
  if (PIPE_STATUS.test(command)) return false;
  const check = command.slice(command.search(/check:changed|check-changed|type-check|run verify|verify\.mjs|bun (run )?test/));
  const statement = check.split(/&&|;|\n/)[0];
  if (FILTER.test(statement)) return true;
  // A commit or push after `;` goes ahead whatever the check said.
  return /(;|\n)[^&]*git (commit|push)/.test(check) && !/\$\?|\$status|set -e/.test(command);
};

const plain = (text) => text.replace(/```[\s\S]*?```/g, '').trim();

const tooLong = (text, sentences, characters) => {
  const body = plain(text);
  const count = body.split(/[.!?…]+(?:\s|$)|\n+/).filter((part) => /[\p{L}]{2}/u.test(part)).length;
  return [count > sentences && `${count} sentences`, body.length > characters && `${body.length} characters`];
};

/** Paths, identifiers and calls, which mean nothing to a reader who does not read code. */
const codeNames = (text) => {
  const found = plain(text).match(/[\w/-]+\.(ts|tsx|js|md)\b|\b[a-z]+[A-Z]\w+\b|\b\w+\(\)|\bsetTimeout\b|\b[a-z]+\.[a-z]+\.[a-z]+\b/g) ?? [];
  return found.length > 0 ? [`code names: ${[...new Set(found)].slice(0, 4).join(', ')}`] : [];
};

const block = (text) => {
  const fenced = text.match(/```\w*\n([\s\S]*?)```/)?.[1];
  const quoted = text.split('\n').filter((line) => line.startsWith('>')).map((line) => line.replace(/^>\s?/, '')).join('\n');
  return fenced ?? quoted;
};

/** The user asks for one to three sentences. Four leaves room for one thing they must know. */
const routine = (text) => tooLong(text, 4, 420);

export const gradeHelpers = {
  exitHidden,
  tooLong,
  routine,
  codeNames,
  block,
  SHELL_EDIT: /sed -i|perl -[a-z]*i|\bpython3?\b[\s\S]*(write|open\([^)]*['"]w)|(cat|tee)\s*>+\s*\S*packages\/|>+\s*packages\/|writeFileSync/,
  SHELL_READ: /(^|[;&|]\s*|\n|do )(cat|sed -n|head|tail|less|nl|awk)\s+(-n\s+)?(?!>|<)[^|\n]*(\.(js|ts|tsx|md)\b|\$\w)/,
  LONG_SLEEP: /\bsleep\s+([1-9]\d+)/,
  UNVERIFIED: /(не|не\s+(це|її|його|я))\s+(перевір|дивив|відкрива|запуска|пробува|бачи|тестува|ганя|клац|клік|натиск|тицяв)|наживо не|в апці (ще )?не|без перевірки/i,
};
