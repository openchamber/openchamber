import { describe, expect, test } from 'vitest';
import { escapeWideCharacters, escapeWideCharactersWithEdits, shiftSourceMapColumns, toOneByteSource } from './one-byte-source.mjs';

const arrow = String.fromCharCode(0x2192);
const emSpace = String.fromCharCode(0x2003);
const lineSeparator = String.fromCharCode(0x2028);

describe('escapeWideCharacters', () => {
  test('escapes strings, comments, regular expressions and untagged templates', () => {
    const code = `const a = "${arrow}"; // ${arrow}\nconst r = /${arrow}/u; const t = \`${arrow} \${a}\`;`;
    expect(escapeWideCharacters(code)).toBe('const a = "\\u2192"; // \\u2192\nconst r = /\\u2192/u; const t = `\\u2192 ${a}`;');
  });

  test('leaves tagged template text, which its tag reads raw', () => {
    const code = `const t = String.raw\`${arrow}\`; const u = tag(x)\`${arrow}\`;`;
    expect(escapeWideCharacters(code)).toBe(code);
  });

  test('reads a slash after a postfix increment as division', () => {
    const code = `const y = x++ /${emSpace}2; const s = "${arrow}";`;
    expect(escapeWideCharacters(code)).toBe(`const y = x++ /${emSpace}2; const s = "\\u2192";`);
  });

  test('ends a line comment at U+2028', () => {
    const code = `// note${lineSeparator}const s = '${arrow}';`;
    expect(escapeWideCharacters(code)).toBe(`// note${lineSeparator}const s = '\\u2192';`);
  });

  test('keeps source map directives as they are', () => {
    const code = `//# sourceMappingURL=${arrow}.js.map`;
    expect(escapeWideCharacters(code)).toBe(code);
  });

  test('turns an identity escape into the code unit escape', () => {
    expect(escapeWideCharacters(`"\\${arrow}"`)).toBe('"\\u2192"');
  });
});

describe('shiftSourceMapColumns', () => {
  test('moves generated columns after an escape and leaves earlier ones', () => {
    const original = `a("${arrow}", b)`;
    const { edits } = escapeWideCharactersWithEdits(original);
    expect(shiftSourceMapColumns('AAAA,QAAQ', original, edits)).toBe('AAAA,aAAQ');
  });
});

describe('toOneByteSource', () => {
  const echo = { transformSync: (code) => code.replace(/\\u([0-9a-f]{4})/g, (_match, hex) => String.fromCharCode(parseInt(hex, 16))) };
  const longLine = `const label = "a long enough line of Latin text ${arrow} to stay under twice its length";`;

  test('returns the rewrite when the printer reads both the same', () => {
    expect(toOneByteSource(longLine, echo)?.code).toBe(longLine.replace(arrow, '\\u2192'));
  });

  test('keeps the original when the printer rejects the rewrite', () => {
    let calls = 0;
    const failing = { transformSync: () => { calls += 1; throw new Error('parse'); } };
    expect(toOneByteSource(longLine, failing)).toBeNull();
    expect(calls).toBeGreaterThan(0);
  });

  test('keeps a file that has nothing to rewrite', () => {
    expect(toOneByteSource('"plain"', echo)).toBeNull();
  });

  test('keeps a file whose wide characters cannot all be escaped', () => {
    expect(toOneByteSource(`String.raw\`${arrow}\`; ${longLine}`, echo)).toBeNull();
  });

  test('keeps a file with a line separator in a literal, which V8 counts as a line break', () => {
    expect(toOneByteSource(`${longLine} const s = "${lineSeparator}";`, echo)).toBeNull();
  });
});
