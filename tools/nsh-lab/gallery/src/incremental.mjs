import path from 'node:path';
import fs from 'node:fs';
import {build} from './build.mjs';
import {catalog} from './catalog.mjs';

// Lift only the two docks' existing named imports into a real NSH bundle.
// Edits with unchanged imports compile against those exact bindings. The
// compiler still processes all the dock bodies and all NSH primitives.
export function incremental(work){
  const project=path.join(work,'packages/nsh');
  const extras=catalog.filter(f=>f.incremental);
  const docks=['form-dock','permission-dock',...extras.map(f=>f.source)];
  const files=docks.map(k=>path.join(project,'src/ui',k+'.tsx'));
  const read=()=>files.map(f=>fs.readFileSync(f,'utf8'));
  const imports=/^import (?:type )?\{[^{}]+\} from "[^"]+";$/gm;
  const signatures=read().map(s=>s.match(imports)?.join('\n'));
  if(signatures.some(s=>!s)||read().some(s=>s.replace(imports,'').match(/^\s*import\b/m)))return null;
  const bindings=new Map();
  const lines=[];
  const getDeps=(source,key)=>source.replace(imports,line=>{
    if(line.includes('from "nsh"')||line.startsWith('import type '))return line;
    const [,symbols,specifier]=line.match(/^import \{([^{}]+)\} from "([^"]+)";$/);
    const module=specifier.startsWith('.')?'./src/ui/'+specifier:specifier;
    const names=symbols.split(',').map(x=>x.trim()).filter(x=>x&&!x.startsWith('type '));
    if(!names.every(x=>/^\w+$/.test(x)))throw Error('Unsupported named import');
    return names.map(name=>{
      const id=`${key}_${name}`;
      if(!bindings.has(id)){
        lines.push(`import {${name} as ${id}} from ${JSON.stringify(module)};`);
        bindings.set(id,name);
      }
      return `const ${name}=globalThis.__galleryDeps.${id};`;
    }).join('\n');
  });
  try{read().forEach((s,i)=>getDeps(s,`d${i}`))}catch{return null}
  const entry=path.join(project,'gallery.tsx');
  const original=fs.readFileSync(entry,'utf8');
  fs.writeFileSync(entry,`${lines.join('\n')}\n${original.replace('mount(Dock);',`
    globalThis.__galleryDeps={${[...bindings.keys()].join(',')}};
    globalThis.__galleryRestore=(rows)=>{for(const row of state.canvas??[state])if(Object.hasOwn(rows,row.id))row.value=rows[row.id]};
    const live=signal([FormDock,PermissionDock,components]);
    globalThis.__galleryShow=(Form,Permission,overrides)=>live.set([Form,Permission,{...components,...overrides}]);
    mount(()=><View class="flex-1">{Dock(...live())}</View>);`).replace('function Dock() {','function Dock(FormDock,PermissionDock,components) {')}`);
  fs.writeFileSync(path.join(project,'increment.tsx'),`
    import {FormDock} from "./form-dock";
    import {PermissionDock} from "./permission-dock";
    ${extras.map((f,i)=>`import {${f.export} as X${i}} from "./${f.source}";`).join('\n')}
    globalThis.__galleryShow(FormDock, PermissionDock,{${extras.map((f,i)=>`"${f.name}":X${i}`)}});
  `);
  return {
    files,
    async compile(dir,base){
      const bodies=read();
      if(bodies.some((s,i)=>s.match(imports)?.join('\n')!==signatures[i]||s.replace(imports,'').match(/\bimport\b/)))return null;
      for(const [i,s] of bodies.entries())fs.writeFileSync(path.join(project,docks[i]+'.tsx'),getDeps(s,`d${i}`));
      const result=await build(dir,'increment.tsx');
      const output=JSON.parse(fs.readFileSync(`${dir}/bundle.json`));
      if(output.chunks.length)return null;
      const compiled=fs.readFileSync(`${dir}/bundle.js`,'utf8');
      fs.renameSync(`${dir}/bundle.js`,`${dir}/patch.js`);
      fs.writeFileSync(`${dir}/live.js`,compiled);
      fs.writeFileSync(`${dir}/patch.js`,'import "./bundle.js";\n'+compiled);
      const metadata=JSON.parse(fs.readFileSync(`${base}/bundle.json`));
      for(const name of ['bundle.js',...metadata.chunks])fs.linkSync(`${base}/${name}`,`${dir}/${name}`);
      fs.writeFileSync(`${dir}/bundle.json`,JSON.stringify({...metadata,patch:true}));
      return {...result,mode:'increment'};
    },
  };
}
