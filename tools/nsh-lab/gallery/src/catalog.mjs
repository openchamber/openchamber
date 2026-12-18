import fs from 'node:fs';
import path from 'node:path';
const dir=path.join(import.meta.dirname,'fixtures');
export const catalog=fs.readdirSync(dir).filter(f=>f.endsWith('.json')).map(f=>{
  const name=f.slice(0,-5),spec=JSON.parse(fs.readFileSync(path.join(dir,f)));
  if(!/^[\w-]+$/.test(name)||!/^[\w/-]+$/.test(spec.source)||!/^\w+$/.test(spec.export))throw Error(f);
  return {...spec,name};
});
export const variants=catalog.flatMap(f=>f.states.map(s=>({width:320,...s,fixture:f.name,sourceName:f.source,targets:{root:'[data-testid=gallery-root]',...f.targets}})));
if(new Set(variants.map(s=>s.id)).size!==variants.length)throw Error('Duplicate fixture id');
export function generate(root){
  const project=path.resolve(root,'packages/nsh');
  for(const side of ['nsh','react']){
    const dest=side==='nsh'?project:path.join(project,'reference/react');
    const lines=[];
    for(const [i,f] of catalog.entries()){
      fs.copyFileSync(`${dir}/${f.name}.${side}.tsx`,`${dest}/fixture-${f.name}.tsx`);
      lines.push(`import {Fixture as F${i}} from "./fixture-${f.name}";`);
      if(side==='nsh')lines.push(`import {${f.export} as C${i}} from "./src/ui/${f.source}";`);
    }
    lines.push(`export const fixtures={${catalog.map((f,i)=>`"${f.name}":F${i}`)}};`);
    if(side==='nsh')lines.push(`export const components={${catalog.map((f,i)=>`"${f.name}":C${i}`)}};`);
    fs.writeFileSync(`${dest}/fixture-registry.ts`,lines.join('\n'));
  }
}
if(import.meta.filename===process.argv[1])generate(process.argv[2]);
