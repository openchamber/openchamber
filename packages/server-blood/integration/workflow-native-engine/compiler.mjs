import { globalNames, parseProgram, Runtime } from 'psychoscript';

const compiler = Runtime.make();
const newline = /\r\n|[\n\r\u2028\u2029]/;
function diagnostic(message, source, index) {
  const lines = source.slice(0, index).split(newline);
  const col = lines.at(-1).length;
  const line = source.slice(index - col).split(newline, 1)[0];
  const from = Math.max(0, col - 120);
  const excerpt = (from ? '…' : '') + line.slice(from, from + 260).trim() + (line.length > from + 260 ? '…' : '');
  return `${message} (line ${lines.length}, column ${col + 1})${excerpt ? `\n${lines.length} | ${excerpt}` : ''}`;
}

function compileError(message, source, offset, before) {
  let reason = message.split(/\n +at /)[0].replace(/^(SyntaxError|Error): /, '')
    .replace(' Code must be plain JavaScript written as a program body.', '');
  const code = before + source.slice(offset);
  const starts = [0];
  for (const m of code.matchAll(new RegExp(newline, 'g'))) starts.push(m.index + m[0].length);
  for (const [, line, col] of message.matchAll(/<program>:(\d+):(\d+)/g)) {
    const position = starts[Number(line) - 1] + Number(col) - 1 - before.length;
    if (position >= 0) {
      reason = diagnostic(reason, source, offset + position);
      break;
    }
  }
  throw new Error(`The script does not compile: ${reason}`);
}

function syntax(node) {
  if (!node) return null;
  switch (node.type) {
    case 'Literal':
      if (node.value === null || ['string', 'boolean'].includes(typeof node.value) || Number.isFinite(node.value)) {
        return { type: node.type, value: node.value };
      }
      break;
    case 'Identifier': return { type: node.type, name: node.name };
    case 'UnaryExpression': return { type: node.type, operator: node.operator, argument: syntax(node.argument) };
    case 'TemplateLiteral': return { type: node.type, expressions: node.expressions.length, value: node.quasis[0].value.cooked };
    case 'ArrayExpression': return { type: node.type, elements: node.elements.map(syntax) };
    case 'ObjectExpression': return { type: node.type, properties: node.properties.map(syntax) };
    case 'Property': {
      const { type, kind, computed, method, shorthand, key, value } = node;
      return { type, kind, computed, method, shorthand, key: syntax(key), value: syntax(value) };
    }
  }
  return { type: 'Other' };
}

export function parse({ script, offset }, invoke) {
  const before = 'return ';
  const delta = offset - before.length;
  const code = before + script.slice(offset);
  let ast = parseProgram(code);
  const typescript = !ast.ok;
  if (typescript) ast = parseProgram(code, { typescript });
  if (!ast.ok) compileError(ast.error.message, script, offset, before);
  const [head, ...statements] = ast.program.body;
  const { prefix, suffix, start } = invoke('syntax', {
    head: head?.type, argument: syntax(head?.argument), end: delta + head?.argument?.end,
    imports: statements.some(node => node.type === 'ImportDeclaration'),
  });
  const program = body => prefix + body + suffix;
  const base = compiler.compile(program(''));
  if (!base.ok) throw new Error(base.error.message);
  const source = program(script.slice(start));
  const result = compiler.compile(source, { typescript });
  if (!result.ok) compileError(result.error.message, script, start, '\n');
  const command = invoke('compiled', {
    builtins: [...globalNames, ...base.value.globals], globals: result.value.globals,
  });
  if (command.op === 'diagnose') {
    const { name, message } = command;
    const hits = [];
    const queue = [...statements];
    while (queue.length) {
      const node = queue.pop();
      if (Array.isArray(node)) {
        for (const child of node) queue.push(child);
      } else if (node?.type) {
        if (node.type === 'Identifier' && node.name === name) hits.push(node);
        for (const key of Object.keys(node)) {
          if (!node.computed && ['key', 'property'].includes(key)) continue;
          if (typeof node[key] === 'object') queue.push(node[key]);
        }
      }
    }
    const candidates = hits.sort((a, b) => a.start - b.start).slice(0, 4);
    for (const node of candidates) {
      const index = delta + node.start;
      if (hits.length > 1) {
        const probe = script.slice(start, index) + 'undefined' + script.slice(delta + node.end);
        const test = compiler.compile(program(probe), { typescript });
        if (!test.ok || test.value.globals.includes(name)) continue;
      }
      throw new Error(diagnostic(message, script, index));
    }
    throw new Error([message, ...candidates.map(node => diagnostic(name, script, delta + node.start))].join('\n'));
  }
  return { source, typescript, command };
}
