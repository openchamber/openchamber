// external: https://github.com/anomalyco/opencode/pull/75510 Same result as OpenCode's regex, which backtracks without end when a pattern has many `*` and does not match.
export const matchWildcard = (input, pattern, ignoreCase) => {
  const text = input.replaceAll('\\', '/');
  const glob = pattern.replaceAll('\\', '/');
  return (glob.endsWith(' *') && scan(text, glob.slice(0, -2), ignoreCase)) || scan(text, glob, ignoreCase);
};

const scan = (text, glob, ignoreCase) => {
  let at = 0;
  let next = 0;
  let star = -1;
  let resume = 0;
  while (at < text.length) {
    if (glob[next] === '*') {
      star = next++;
      resume = at;
    } else if (next < glob.length && (glob[next] === '?' || sameCharacter(glob[next], text[at], ignoreCase))) {
      at++;
      next++;
    } else if (star === -1) {
      return false;
    } else {
      next = star + 1;
      at = ++resume;
    }
  }
  while (glob[next] === '*') next++;
  return next === glob.length;
};

const sameCharacter = (a, b, ignoreCase) => a === b || (ignoreCase && foldCase(a) === foldCase(b));

const foldCase = (character) => {
  const upper = character.toUpperCase();
  return upper.length !== 1 || (character.charCodeAt(0) > 127 && upper.charCodeAt(0) < 128) ? character : upper;
};
