import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {relative,sha} from './input.mjs';
const parser=createRequire(import.meta.url)('../../work/node_modules/.bun/@babel+parser@7.29.0/node_modules/@babel/parser/lib/index.js');
const root=fs.realpathSync('base-ad80162f');
const graph=new Map();
const file=p=>relative(p)&&p.startsWith('packages/')&&fs.statSync(root+'/'+p,{throwIfNoEntry:false})?.isFile()&&fs.realpathSync(root+'/'+p)===root+'/'+p;
function resolve(from,spec){
  const target=spec.startsWith('.')?path.join(path.dirname(from),spec):spec.startsWith('@/')?'packages/ui/src/'+spec.slice(2):null;
  if(!target)return;
  return ['', '.ts','.tsx','.js','.jsx','/index.ts','/index.tsx'].map(s=>target+s).find(file);
}
function edges(from){
  if(graph.has(from))return graph.get(from);
  const deps=[];
  graph.set(from,deps);
  if(!/\.[jt]sx?$/.test(from))return deps;
  try{
    const code=fs.readFileSync(root+'/'+from,'utf8');
    const ast=parser.parse(code,{sourceType:'module',plugins:['typescript','jsx']});
    for(const decl of ast.program.body){
      if(!decl.source||decl.importKind==='type'||decl.exportKind==='type'||decl.specifiers?.length&&decl.specifiers.every(s=>s.importKind==='type'||s.exportKind==='type'))continue;
      const dep=resolve(from,decl.source.value);
      if(dep)deps.push(dep);
    }
  }catch{/* An unresolved dependency cannot earn a confirmed cause. */}
  return deps;
}
export function routes(row){
  const entry=row.side==='nsh'?`packages/nsh/src/ui/${row.unit}.tsx`:`packages/nsh/reference/react/fixtures/${row.unit}.tsx`;
  const queue=[entry,...new Set(row.reference.regions.map(r=>r.component).filter(Boolean))].filter(file).map(p=>[p]);
  if(!row.changes.length)return new Map();
  const seen=new Set(),found=new Map(),goals=new Set(row.changes.map(c=>c.path));
  for(let i=0;i<queue.length&&seen.size<750&&found.size<goals.size;i++){
    const chain=queue[i],p=chain.at(-1);
    if(seen.has(p))continue;
    seen.add(p);
    if(goals.has(p)&&row.changes.some(c=>c.path===p&&c.before===sha(fs.readFileSync(root+'/'+p)))){
      found.set(p,chain);
      if(found.size===goals.size)break;
    }
    if(chain.length>=7)continue;
    for(const dep of edges(p))if(!seen.has(dep))queue.push([...chain,dep]);
  }
  return found;
}
