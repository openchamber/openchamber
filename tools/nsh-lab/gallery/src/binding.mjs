import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {validate,snapshot} from './identity.mjs';
import {collect} from './records.mjs';
const sha=data=>createHash('sha256').update(data).digest('hex');
const read=f=>JSON.parse(fs.readFileSync(f));
const runtime=(archive='src/')=>sha(JSON.stringify(['fast.mjs','binding.mjs','continue','fixture.mjs','catalog.mjs','graphic.mjs'].map(f=>sha(fs.readFileSync((['fixture.mjs','catalog.mjs'].includes(f)?'src/':archive)+f)))));
export function check(dir,expected){
  const key=validate(dir,expected);
  if(!key)return null;
  if(!fs.existsSync(dir+'/runtime.json')){
    if(fs.existsSync(dir+'/rows.jsonl')||fs.existsSync(dir+'/compiled'))verifyBuild(dir);
    return key;
  }
  const proof=read(dir+'/runtime.json');
  const base=proof.previous[0];
  if(!/^evidence\/discovery\/pairs-\w+$/.test(base)||validate(base,expected)!==key)return null;
  verifyBuild(base);
  if(JSON.stringify(read(dir+'/sources.json'))!==JSON.stringify(read(base+'/sources.json')))throw Error('Invalid source list');
  if(proof.version!==3)return null;
  const current=sha(key+runtime()+expected);
  return proof.key===current?current:null;
}
function verifyBuild(input){
  const compiled=input+'/compiled';
  const files=['bundle','react'].flatMap(d=>fs.readdirSync(`${compiled}/${d}`,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>path.relative(compiled,path.join(e.parentPath,e.name))).sort());
  files.push('selection.json');
  if(sha(JSON.stringify(files.map(f=>[f,sha(fs.readFileSync(compiled+'/'+f))])))!==read(input+'/identity.json').artifacts)throw Error('Changed compiled bytes');
  const groups=read(compiled+'/selection.json').map(({states,...g})=>g);
  if(JSON.stringify(groups)!==JSON.stringify(read(input+'/sources.json')))throw Error('Changed selection');
}
if(process.argv[1]===import.meta.filename){
  const [input,out,...earlier]=process.argv.slice(2);
  const expected=snapshot();
  const raw=validate(input,expected);
  if(!raw)throw Error('Stale build');
  verifyBuild(input);
  const key=sha(raw+runtime()+expected);
  const seen=[],fail=[],retry=[],dom=[],rows=new Map();
  for(const dir of [input,...earlier]){
    const sourceKey=check(dir,expected);
    if(!sourceKey||validate(dir,expected)!==raw)throw Error('Incompatible evidence');
    collect(dir,sourceKey,rows);
  }
  for(const [id,pair] of rows){
    if(pair.retry){retry.push(id);continue}
    if(pair.verified&&pair.proof==='dom'){dom.push(id);continue}
    seen.push(id+':light',id+':dark');
    if(!pair.verified)fail.push(id);
  }
  fs.writeFileSync(out+'/runtime.json',JSON.stringify({version:3,key,raw,previous:[input,...earlier]}));
  fs.writeFileSync(out+'/seen.json',JSON.stringify({seen,fail,retry,dom}));
  console.log('Recheck',retry.length,'prior pairs',rows.size);
}
