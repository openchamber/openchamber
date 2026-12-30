type Signature = (component: string) => readonly string[] | undefined;
const charts = new Set(['LineChart', 'BarChart', 'Heatmap', 'Waterfall', 'Gantt']);
const identifier = /^[a-z_]\w*$/;

function tokensOf(source: string): string[] | null {
  const token = /\s+|#[^\n]*|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[A-Za-z_]\w*|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[()[\]{},:=]/y;
  const tokens: string[] = [];
  while (token.lastIndex < source.length) {
    // In {"title:"text"} the quote after the colon opens the value.
    // Keep the broken key distinct until the object reader confirms its position.
    if (source.startsWith('"title:', token.lastIndex) && ['{', ','].includes(tokens.at(-1) ?? '')
      && /^"title:\s*"(?:\\.|[^"\\])*"\s*[,}]/.test(source.slice(token.lastIndex))) {
      tokens.push('"title');
      token.lastIndex += '"title'.length;
      continue;
    }
    const text = token.exec(source)?.[0];
    if (!text) return null;
    if (!/^(?:\s|#|\/\/)/.test(text)) tokens.push(text);
  }
  return tokens;
}

export function recoverReply(source: string, signature: Signature): string | null {
  const tokens = tokensOf(source) ?? [];
  if (!tokens.length) return null;
  const definitions = new Map<string, string>();
  const aliases = new Map<string, string>();
  for (const [i, token] of tokens.entries()) {
    if (token !== '=') continue;
    if (tokens[i + 2] === '(') definitions.set(tokens[i - 1], tokens[i + 1]);
    else if (identifier.test(tokens[i + 1])) aliases.set(tokens[i - 1], tokens[i + 1]);
  }
  for (const start of aliases.keys()) {
    const path: string[] = [];
    let name = start;
    for (let target = aliases.get(name); target; target = aliases.get(name)) {
      path.push(name);
      aliases.delete(name);
      name = target;
    }
    const component = definitions.get(name);
    if (component) for (const alias of path) definitions.set(alias, component);
  }
  let at = 0;
  let changed = false;
  function take(text: string): boolean {
    if (tokens[at] !== text) return false;
    at++;
    return true;
  }
  const componentAt = () => tokens[at + 1] === '(' ? tokens[at] : definitions.get(tokens[at]);

  function value(depth: number, stepItems = false): string | null {
    if (depth > 64) return null;
    const first = tokens[at++];
    if (!first || first === '"title') return null;
    const object = first === '{';
    const array = first === '[';
    const call = !array && !object && take('(');
    if (!call && !array && !object) {
      return identifier.test(first) || /^["'\d-]/.test(first) ? first : null;
    }
    const keys = call ? signature(first) : undefined;
    if (call && !keys) return null;
    const end = object ? '}' : array ? ']' : ')';
    const parts: (string | undefined)[] = [];
    const fields = new Set<string>();
    let named = false;
    while (!take(end)) {
      let position = parts.length;
      let prefix = '';
      if (object || (keys && tokens[at + 1] === ':')) {
        let key = tokens[at++];
        if (object && stepItems && key === '"title') {
          key = 'title';
          changed = true;
        } else if (object && /^"[a-z_]\w*"$/.test(key)) {
          key = key.slice(1, -1);
        }
        if (!key || !identifier.test(key) || !take(':') || fields.has(key)) return null;
        fields.add(key);
        if (keys) {
          position = keys.indexOf(key);
          if (position < 0 || parts[position] !== undefined) return null;
          named = true;
          changed = true;
        } else prefix = `${key}:`;
      } else if (named) return null;

      const slot = keys?.[position];
      const component = componentAt();
      let item = value(depth + 1, (first === 'Steps' && slot === 'items') || (array && stepItems));
      if (item === null) return null;
      if (component && (slot === 'series' || slot === 'children' || slot === 'tabs')) {
        if (slot === 'series' && component !== 'Series') return null;
        if (slot === 'tabs' && component !== 'Tab') return null;
        if (slot === 'children' && ['Series', 'Tab', 'Stack'].includes(component)) return null;
        item = `[${item}]`;
        changed = true;
      }
      parts[position] = prefix + item;
      if (tokens[at] !== end && !take(',')) return null;
    }
    if (parts.includes(undefined)) return null;
    return (call ? `${first}(` : first) + parts.join(',') + end;
  }

  const statements = new Map<string, string>();
  while (at < tokens.length) {
    const assigned = tokens[at + 1] === '=';
    if (!assigned && (at || !charts.has(tokens[at]))) return null;
    const name = assigned ? tokens[at++] : 'root';
    if (assigned) at++;
    if (!identifier.test(name) || statements.has(name)) return null;
    const component = componentAt();
    let body = value(0);
    if (body === null || (!assigned && at !== tokens.length)) return null;
    if (name === 'root' && component && charts.has(component)) {
      body = `Stack([${body}])`;
      changed = true;
    }
    statements.set(name, body);
  }
  if (!statements.has('root') && statements.size === 1 && charts.has([...definitions.values()][0])) {
    statements.set('root', `Stack([${[...statements.keys()][0]}])`);
    changed = true;
  }
  if (!changed || !statements.has('root')) return null;
  return Array.from(statements, ([name, body]) => `${name} = ${body}`).join('\n');
}
