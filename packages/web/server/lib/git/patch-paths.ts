const C_ESCAPES = new Map([['a', '\x07'], ['b', '\b'], ['t', '\t'], ['n', '\n'], ['v', '\v'], ['f', '\f'], ['r', '\r']]);

export const readGitName = (token: string) => {
  const key = /^"(.*)"$/.exec(token)?.[1];
  if (key === undefined) return { name: token.includes('\ufffd') ? null : token, key: token };
  const raw = Buffer.from(key.split(/(\\[0-7]{3}|\\.)/).flatMap((part) => {
    if (/^\\[0-7]{3}$/.test(part)) return [Number.parseInt(part.slice(1), 8)];
    const text = part.startsWith('\\') ? C_ESCAPES.get(part.slice(1)) ?? part.slice(1) : part;
    return [...Buffer.from(text)];
  }));
  const name = raw.toString('utf8');
  return { name: !key.includes('\ufffd') && Buffer.from(name).equals(raw) ? name : null, key };
};

const QUOTED = String.raw`"(?:[^"\\]|\\.)*"`;
const QUOTED_TOKEN = new RegExp(`^${QUOTED}(?=\\t|$)`);
const QUOTED_HEADER = [
  new RegExp(String.raw`^diff --git (${QUOTED}|a/.+) (${QUOTED})$`),
  new RegExp(String.raw`^diff --git (${QUOTED}) (b/.+)$`),
];

const headerTokens = (line: string) => {
  const quoted = QUOTED_HEADER.map((pattern) => pattern.exec(line)).find(Boolean);
  if (quoted) return [quoted[1] ?? '', quoted[2] ?? ''];
  const names = line.slice('diff --git '.length);
  const half = (names.length - 'a/ b/'.length) / 2;
  const same = names.slice('a/'.length, 'a/'.length + half);
  if (line.startsWith('diff --git a/') && names.slice('a/'.length + half) === ` b/${same}`) return [`a/${same}`, `b/${same}`];
  const unquoted = /^diff --git (a\/.+?) (b\/.+)$/.exec(line);
  return unquoted ? [unquoted[1] ?? '', unquoted[2] ?? ''] : null;
};

const sideOf = (token = '') => {
  const { name, key } = readGitName(token);
  return { name: name?.replace(/^[ab]\//, '') ?? null, key: key.replace(/^[ab]\//, '') };
};

export const parseDiffHeaderPaths = (line: string) => {
  const tokens = headerTokens(line);
  return tokens ? { from: sideOf(tokens[0]), to: sideOf(tokens[1]) } : null;
};

export const patchLinePath = (line: string) => {
  const value = line.replace(/^(?:---|\+\+\+) /, '');
  if (!value || value === '/dev/null') return null;
  const token = value.startsWith('"') ? QUOTED_TOKEN.exec(value)?.[0] : value.split('\t', 1)[0];
  return token ? readGitName(token).name : null;
};

export const splitPatchByFile = (diff: string) => {
  const parts = new Map<string, string>();
  const lines = diff.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const starts = lines.flatMap((line, index) => (line.startsWith('diff --git ') ? [index] : []));
  starts.forEach((start, position) => {
    const chunk = lines.slice(start, starts[position + 1] ?? lines.length);
    const hunk = chunk.findIndex((line) => line.startsWith('@@ '));
    const header = hunk === -1 ? chunk : chunk.slice(0, hunk);
    const named = (marker: string, prefix: string) => {
      const line = header.find((entry) => entry.startsWith(marker));
      if (!line || line === `${marker}/dev/null`) return undefined;
      const { name } = readGitName(line.slice(marker.length).replace(/\t.*$/, ''));
      return name?.startsWith(prefix) ? name.slice(prefix.length) : name;
    };
    const found = [named('+++ ', 'b/'), named('rename to ', ''), named('copy to ', ''), named('--- ', 'a/')].find((name) => name !== undefined);
    const path = found === undefined ? parseDiffHeaderPaths(chunk[0] ?? '')?.to.name : found;
    if (path) parts.set(path, `${chunk.join('\n')}\n`);
  });
  return parts;
};
