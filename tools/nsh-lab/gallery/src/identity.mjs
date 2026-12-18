import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setting} from './machine.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const cache=new Map();
function hash(file){
  const abs=path.resolve(file);
  if(!cache.has(abs))cache.set(abs,sha(fs.readFileSync(abs)));
  return cache.get(abs);
}
function tree(dir){
  return fs.readdirSync(dir,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>path.join(e.parentPath,e.name)).sort();
}
function digest(files){
  return sha(JSON.stringify(files.map(f=>[f,hash(f)])));
}
export function snapshot(){
  cache.clear();
  const base='base-ad80162f';
  const files=['nsh/src','nsh/reference/react','nsh/harness','ui/src','account-core/src','sdk/src','web/src'].flatMap(dir=>tree(`${base}/packages/${dir}`));
  files.push(...tree('generated'),...tree('web'),...['generate.mjs','build.mjs','server.mjs','chrome.mjs','wide.mjs','fast.mjs','fixture.mjs','catalog.mjs','render-import.mjs','stage','identity.mjs','import-pairs'].map(f=>'src/'+f),
    `${base}/bun.lock`,`${base}/postcss.config.js`,`${base}/packages/nsh/nsh.json`,process.execPath,
    setting('bundle'),setting('chrome'),execFileSync('sh',['-c','command -v convert'],{encoding:'utf8'}).trimEnd(),'src/machine.mjs','src/machine.sh');
  files.push(...tree(base+'/packages/nsh/units').filter(f=>/\.(svg|ttf|tsx?|webm|wav|mp4|json)$/.test(f)&&!f.endsWith('.layout.json')||f.endsWith('fixture-qr.png')));
  const all=[...files,'src/graphic.mjs','src/records.mjs'];
  return sha(JSON.stringify([3,setting('root'),setting('base'),setting('deps'),digest(all)]));
}
export function validate(dir,expected){
  const manifest=JSON.parse(fs.readFileSync(dir+'/identity.json'));
  const {key,...content}=manifest;
  if(content.version!==3||!expected||content.source!==expected||key!==sha(JSON.stringify(content)))return null;
  for(const [file,value] of Object.entries(content.deps)){
    if(!file.includes('/node_modules/')&&!file.startsWith(setting('deps')+'/')&&!file.startsWith('base-ad80162f/'))return null;
    if(hash(file)!==value)return null;
  }
  return key;
}
if(process.argv[1]===import.meta.filename){
  if(process.argv[2]==='snapshot')console.log(snapshot());
  else{
    const bundle=JSON.parse(fs.readFileSync('bundle/bundle.json'));
    const deps={},staged={};
    for(const file of new Set([...bundle.watchFiles,...JSON.parse(fs.readFileSync('vite-inputs.json'))])){
      if(!path.isAbsolute(file)||!fs.statSync(file,{throwIfNoEntry:false})?.isFile())continue;
      const abs=fs.realpathSync(file);
      const rel=path.relative(path.resolve('work'),abs);
      if(!rel.startsWith('../')){
        staged[rel]=hash(abs);
        const origin='base-ad80162f/'+rel;
        if(fs.existsSync(origin)&&!rel.includes('/fixtures/')&&!rel.endsWith('reference/react/main.tsx')&&!rel.endsWith('/vite.config.mjs')&&!rel.includes('/i18n/catalog')&&hash(origin)!==hash(abs))throw Error('Unexpected staged bytes: '+rel);
      }else{
        const from=path.relative(fs.realpathSync('base-ad80162f'),abs);
        if(from.startsWith('../')&&!abs.includes('/node_modules/'))throw Error('Unbound dependency: '+abs);
        deps[from.startsWith('../')?abs:'base-ad80162f/'+from]=hash(abs);
      }
    }
    const source=snapshot();
    if(source!==process.env.GALLERY_SEAL)throw Error('Sources changed during build');
    const content={version:3,source,deps,staged:sha(JSON.stringify(staged)),artifacts:digest([...tree('bundle'),...tree('react'),'selection.json']),chunks:bundle.chunks.length};
    const key=sha(JSON.stringify(content));
    fs.writeFileSync(process.env.GALLERY_IMPORT_OUT+'/identity.json',JSON.stringify({key,...content}));
    console.log('Build inputs',Object.keys(staged).length,Object.keys(deps).length,bundle.chunks.length,key);
  }
}
