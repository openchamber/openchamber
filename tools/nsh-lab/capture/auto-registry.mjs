import {createRequire} from 'node:module';
import path from 'node:path';
const require=createRequire(path.resolve('work/package.json'));
const {parse}=require('./node_modules/.bun/@babel+parser@7.29.0/node_modules/@babel/parser');

const componentName = /^[A-Z][A-Za-z0-9_$]*$/;
const callName = node => node.type==='Identifier' ? node.name :
  node.type==='MemberExpression' && !node.computed ? node.property.name : null;

export function autoRegistry(ui) {
  const modules = new Set();
  return {
    name: 'synthetic-react-boundaries',
    enforce: 'pre',
    transform(source, id) {
      if (!id.startsWith(ui + '/components/') || !id.endsWith('.tsx') || /\.(test|spec|stories)\.tsx$/.test(id)) return;
      const file = parse(source,{sourceType:'module',plugins:['typescript','jsx','decorators-legacy']});
      const names = [];
      for (const item of file.program.body) {
        const statement=item.declaration??item;
        if (statement.type==='FunctionDeclaration' && statement.id &&
            componentName.test(statement.id.name)) names.push(statement.id.name);
        if (statement.type!=='VariableDeclaration') continue;
        for (const {id,init} of statement.declarations) {
          if (id.type!=='Identifier'||!componentName.test(id.name)||!init) continue;
          if (['ArrowFunctionExpression','FunctionExpression'].includes(init.type) ||
              (init.type==='CallExpression' && ['memo','forwardRef'].includes(callName(init.callee)))) {
            names.push(id.name);
          }
        }
      }
      if (!names.length) return;
      modules.add(id);
      const relative = id.slice(ui.length + 1);
      const entries = names.map(name =>
        `(globalThis.__captureTypes ??= new Map()).set(${JSON.stringify(relative + '#' + name)}, ${name});`);
      return {code: source + '\n;\n' + entries.join('\n'), map: null};
    },
    generateBundle(_options, bundle) {
      const manifest = {};
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        for (const id of Object.keys(chunk.modules)) {
          if (modules.has(id)) manifest[id.slice(ui.length + 1)] = chunk.fileName;
        }
      }
      this.emitFile({type:'asset',fileName:'assets/capture-registry.json',source:JSON.stringify(manifest)});
    },
  };
}
