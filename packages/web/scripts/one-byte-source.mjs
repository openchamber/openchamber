const KEYWORDS_BEFORE_EXPRESSION = new Set([
  'return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await',
]);

const WIDE = /[\u0100-\uffff]/;
const LINE_TERMINATORS = new Set(['\n', '\r', '\u2028', '\u2029']);
const DIRECTIVE = /^\/\/[#@]\s*source(?:Mapping)?URL=/;

const isIdentifierChar = (char) => /[\p{ID_Continue}$\u200c\u200d]/u.test(char);
const isWord = (token) => /^[\p{ID_Continue}$]+$/u.test(token);

export const hasWideCharacters = (code) => WIDE.test(code);

export const escapeWideCharactersWithEdits = (code) => {
  let out = '';
  let index = 0;
  let previous = '';
  const braces = [];
  const edits = [];

  const take = (end, escape) => {
    const text = code.slice(index, end);
    if (!escape || !WIDE.test(text)) {
      out += text;
      index = end;
      return;
    }
    for (let at = 0; at < text.length; at += 1) {
      const unit = text.charCodeAt(at);
      if (unit < 0x100 || unit === 0x2028 || unit === 0x2029) {
        out += text[at];
        continue;
      }
      let slashes = 0;
      while (out.endsWith('\\'.repeat(slashes + 1))) slashes += 1;
      const identityEscape = slashes % 2 === 1;
      if (identityEscape) out = out.slice(0, -1);
      out += `\\u${unit.toString(16).padStart(4, '0')}`;
      edits.push({ offset: index + at, delta: identityEscape ? 4 : 5 });
    }
    index = end;
  };

  const regexAllowed = () => {
    if (previous === '') return true;
    if (previous === '++' || previous === '--') return false;
    if (isWord(previous)) return KEYWORDS_BEFORE_EXPRESSION.has(previous);
    return !/^[)\]}]$/.test(previous);
  };

  const templateIsTagged = () => previous !== '' && (isWord(previous)
    ? !KEYWORDS_BEFORE_EXPRESSION.has(previous)
    : /^[)\]`]$/.test(previous));

  const scanTemplate = (tagged) => {
    let end = index;
    while (end < code.length) {
      const char = code[end];
      if (char === '\\') { end += 2; continue; }
      if (char === '`') { take(end + 1, !tagged); previous = '`'; return; }
      if (char === '$' && code[end + 1] === '{') {
        take(end + 2, !tagged);
        braces.push({ template: true, tagged });
        previous = '{';
        return;
      }
      end += 1;
    }
    take(code.length, !tagged);
  };

  const lineEnd = (from) => {
    let end = from;
    while (end < code.length && !LINE_TERMINATORS.has(code[end])) end += 1;
    return end;
  };

  while (index < code.length) {
    const char = code[index];
    const next = code[index + 1];
    if (char === '/' && next === '/') {
      const end = lineEnd(index);
      take(end, !DIRECTIVE.test(code.slice(index, end)));
    } else if (char === '/' && next === '*') {
      const end = code.indexOf('*/', index + 2);
      take(end === -1 ? code.length : end + 2, true);
    } else if (char === '"' || char === "'") {
      let end = index + 1;
      while (end < code.length && code[end] !== char) end += code[end] === '\\' ? 2 : 1;
      take(end + 1, true);
      previous = 'string';
    } else if (char === '`') {
      const tagged = templateIsTagged();
      take(index + 1, false);
      scanTemplate(tagged);
    } else if (char === '/' && regexAllowed()) {
      let end = index + 1;
      let inClass = false;
      while (end < code.length && !LINE_TERMINATORS.has(code[end])) {
        const current = code[end];
        if (current === '\\') { end += 2; continue; }
        if (current === '[') inClass = true;
        else if (current === ']') inClass = false;
        else if (current === '/' && !inClass) break;
        end += 1;
      }
      end += 1;
      while (end < code.length && /[a-z]/.test(code[end])) end += 1;
      take(end, true);
      previous = 'regex';
    } else if ((char === '+' || char === '-') && next === char) {
      take(index + 2, false);
      previous = char + char;
    } else if (char === '{') {
      braces.push({ template: false });
      take(index + 1, false);
      previous = '{';
    } else if (char === '}') {
      const open = braces.pop();
      take(index + 1, false);
      previous = '}';
      if (open?.template) scanTemplate(open.tagged);
    } else if (/\s/.test(char)) {
      take(index + 1, false);
    } else if (isIdentifierChar(char)) {
      let end = index + 1;
      while (end < code.length && isIdentifierChar(code[end])) end += 1;
      previous = code.slice(index, end);
      take(end, true);
    } else {
      previous = char;
      take(index + 1, false);
    }
  }
  return { code: out, edits };
};

export const escapeWideCharacters = (code) => escapeWideCharactersWithEdits(code).code;

const VLQ_DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const decodeVlq = (text, from) => {
  let value = 0;
  let shift = 0;
  let at = from;
  for (;;) {
    const digit = VLQ_DIGITS.indexOf(text[at]);
    at += 1;
    value += (digit & 31) << shift;
    if ((digit & 32) === 0) break;
    shift += 5;
  }
  return { value: value & 1 ? -(value >>> 1) : value >>> 1, next: at };
};

const encodeVlq = (value) => {
  let rest = value < 0 ? (-value << 1) | 1 : value << 1;
  let text = '';
  do {
    let digit = rest & 31;
    rest >>>= 5;
    if (rest > 0) digit |= 32;
    text += VLQ_DIGITS[digit];
  } while (rest > 0);
  return text;
};

const lineStarts = (code) => {
  const starts = [0];
  for (let index = 0; index < code.length; index += 1) {
    const char = code[index];
    if (char === '\r' && code[index + 1] === '\n') continue;
    if (LINE_TERMINATORS.has(char)) starts.push(index + 1);
  }
  return starts;
};

export const shiftSourceMapColumns = (mappings, original, edits) => {
  if (edits.length === 0) return mappings;
  const starts = lineStarts(original);
  const editsByLine = new Map();
  let line = 0;
  for (const edit of edits) {
    while (line + 1 < starts.length && starts[line + 1] <= edit.offset) line += 1;
    const list = editsByLine.get(line) ?? [];
    list.push({ column: edit.offset - starts[line], delta: edit.delta });
    editsByLine.set(line, list);
  }
  return mappings.split(';').map((segments, lineIndex) => {
    const lineEdits = editsByLine.get(lineIndex);
    if (!lineEdits || segments === '') return segments;
    let column = 0;
    let shiftedPrevious = 0;
    return segments.split(',').map((segment) => {
      const { value, next } = decodeVlq(segment, 0);
      column += value;
      const shifted = column + lineEdits.reduce((sum, edit) => (edit.column < column ? sum + edit.delta : sum), 0);
      const text = encodeVlq(shifted - shiftedPrevious) + segment.slice(next);
      shiftedPrevious = shifted;
      return text;
    }).join(',');
  }).join(';');
};

export const toOneByteSource = (code, transpiler) => {
  if (!hasWideCharacters(code)) return null;
  const escaped = escapeWideCharactersWithEdits(code);
  if (hasWideCharacters(escaped.code) || escaped.code.length >= code.length * 2) return null;
  try {
    return transpiler.transformSync(escaped.code) === transpiler.transformSync(code) ? escaped : null;
  } catch {
    return null;
  }
};

if (import.meta.main) {
  const { readdir, readFile, writeFile } = await import('node:fs/promises');
  const path = await import('node:path');
  const root = path.resolve(process.argv[2] ?? 'build/server');
  const transpiler = new Bun.Transpiler({ loader: 'js' });
  let rewritten = 0;
  let kept = 0;
  const rewriteMap = async (file, code, edits) => {
    const mapFile = `${file}.map`;
    const text = await readFile(mapFile, 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (text === null) return;
    const map = JSON.parse(text);
    map.mappings = shiftSourceMapColumns(map.mappings, code, edits);
    await writeFile(mapFile, JSON.stringify(map));
  };
  const walk = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'built-in-extensions') await walk(file);
        continue;
      }
      if (!/\.(?:m|c)?js$/.test(entry.name)) continue;
      const code = await readFile(file, 'utf8');
      if (!hasWideCharacters(code)) continue;
      const result = toOneByteSource(code, transpiler);
      if (!result) {
        kept += 1;
        continue;
      }
      await rewriteMap(file, code, result.edits);
      await writeFile(file, result.code);
      rewritten += 1;
    }
  };
  await walk(root);
  console.log(`[one-byte-source] ${rewritten} files rewritten to one byte per character, ${kept} kept as they were`);
}
