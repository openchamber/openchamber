import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const WILDCARD_MODULE = '// src/util/wildcard.ts';
const WILDCARD_MATCH = /(function \w+\(input, pattern, ignoreCase = process\.platform === "win32"\) \{)[\s\S]*?new RegExp\("\^" \+ escaped[^\n]*\n\}/;

export const replaceWildcardMatch = (code) => {
  if (!code.includes(WILDCARD_MODULE)) return undefined;
  if (!WILDCARD_MATCH.test(code)) throw new Error('Cannot find the OpenCode wildcard regex');
  const replaced = code.replace(WILDCARD_MATCH, '$1\n  return __ocMatchWildcard(input, pattern, ignoreCase);\n}');
  return `import { matchWildcard as __ocMatchWildcard } from "openchamber:wildcard-match";\n${replaced}`;
};

// external: https://github.com/anomalyco/opencode/pull/75510 Drop this once the pinned OpenCode has it.
export const wildcardMatchPlugin = (rewritten) => ({
  name: 'opencode-wildcard-match',
  setup(build) {
    build.onResolve({ filter: /^openchamber:wildcard-match$/ }, () => ({
      path: fileURLToPath(new URL('../opencode-server/wildcard-match.mjs', import.meta.url)),
    }));
    build.onLoad({ filter: /[/\\]@opencode[/\\]core[/\\]dist[/\\]chunks[/\\][^/\\]+\.js$/ }, async ({ path }) => {
      const contents = replaceWildcardMatch(await fs.promises.readFile(path, 'utf8'));
      if (contents === undefined) return undefined;
      rewritten.add(path);
      return { loader: 'js', contents };
    });
  },
});
