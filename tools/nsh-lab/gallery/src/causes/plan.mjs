import fs from 'node:fs';
import path from 'node:path';
import {readFile,relative,sha,requireValue as check} from './input.mjs';
const [box,input,...args]=process.argv.slice(2);
import {setting} from '../machine.mjs';
const lab=fs.realpathSync(setting('root'));
const baseRoot=fs.realpathSync(setting('base'));
check(fs.realpathSync('base-e48fb08b')===baseRoot,'Wrong sealed base');
function local(p){
  const abs=path.resolve(p);
  check(abs.startsWith(lab+'/')&&fs.realpathSync(abs)===abs,'Expected VM1 lab path without symlinks');
  return abs;
}
const src=local(input),out=process.env.CAUSE_OUT;
const catalogue=JSON.parse(fs.readFileSync(path.join(process.env.GALLERY_BUILD,'compiled/selection.json')));
let manifest,paths,key;
if(args[0]==='--manifest'){
  const bytes=readFile(local(args[1]),64*1024**2);
  manifest=JSON.parse(bytes);key=sha(bytes);
  if(process.env.NSH_LAB_CANDIDATE)check(key===process.env.NSH_LAB_CANDIDATE,'Candidate digest mismatch');
  check(args[2]==='--paths','Supply the exact changed-path list');
  paths=JSON.parse(readFile(local(args[3]),1024**2));
  args.splice(0,4);
}else{
  paths=[];
  function walk(folder,depth){
    check(depth<30,'Overlay too deep');
    for(const f of fs.readdirSync(folder,{withFileTypes:true})){
      const full=path.join(folder,f.name),p=path.relative(src,full);
      if(f.isDirectory()){
        check(p==='packages'||/^packages\/(?:nsh|ui|sdk|account-core|web)(?:\/src(?:\/.*)?)?$/.test(p),'Expected a sparse overlay');
        walk(full,depth+1);
      }else{
        check(f.isFile()&&paths.length<100,'Expected regular files only, at most 100');
        paths.push(p);
      }
    }
  }
  walk(src,0);
}
check(Array.isArray(paths)&&paths.length>0&&paths.length<=100&&new Set(paths).size===paths.length,'Expected 1–100 distinct edited paths');
const cases=[],selection=new Set();
check(args.length>0&&args.length<=16&&new Set(args).size===args.length,'Expected 1–16 distinct unit:state selectors');
for(const arg of args){
  const [unit,id,...rest]=arg.split(':');
  const group=catalogue.find(g=>g.unit===unit);
  check(!rest.length&&group?.ids.includes(id)&&[unit,id].every(k=>/^[\w-]+$/.test(k)),'Unknown starting state: '+arg);
  selection.add(group);
  for(const theme of ['light','dark'])cases.push({unit,id,theme});
}
let total=0;
const changes=paths.sort().map((p,i)=>{
  check(relative(p)&&/^packages\/(?:nsh|ui|sdk|account-core|web)\/src\/.+\.tsx?$/.test(p)&&!/\.(?:d|states|test|spec|generated)\.tsx?$/.test(p),'Unsupported input: '+p);
  const base=readFile(path.resolve(baseRoot,p),4*1024**2);
  const bytes=readFile(path.join(src,p),4*1024**2);
  total+=bytes.length;
  check(total<16*1024**2&&Buffer.from(bytes.toString()).equals(bytes),'Oversized or non-UTF8 changes');
  const before=sha(base),after=sha(bytes);
  if(manifest)check(manifest[p]?.[0]==='f'&&manifest[p][1]===after,'Changed file does not match manifest: '+p);
  check(before!==after,'Unchanged input: '+p);
  fs.writeFileSync(`${box}/edit-${i}`,bytes);
  return {path:p,before,after};
});
const plan={schema:1,manifest:key,overlay:sha(JSON.stringify(changes)),changes,cases};
fs.writeFileSync(box+'/selection.json',JSON.stringify([...selection]));
fs.writeFileSync(out+'/candidate-input.json',JSON.stringify(plan,null,2));
