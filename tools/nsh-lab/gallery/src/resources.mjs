import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {loadGolden} from './golden.mjs';
if(process.env.GALLERY_RECORD!==undefined)throw Error('Recording is disabled');
if(fs.existsSync('golden')||['check','compare','pairs'].includes(process.argv[2]))loadGolden();
const hash=file=>createHash('sha256').update(fs.readFileSync(file)).digest('hex');
import {setting} from './machine.mjs';
const dep=setting('deps');
const assets='web/OpenChamber NSH Test';
function files(dir){
  return fs.readdirSync(dir,{withFileTypes:true,recursive:true}).filter(f=>f.isFile()).map(f=>path.join(f.parentPath,f.name)).sort();
}
const inputs=['logs/web-files.sha256',setting('bundle'),dep+'/bun.lock',dep+'/packages/nsh/.nsh/tsconfig.json',
  'generated/packages/nsh/.nsh/rust-describe/description.json','generated/packages/nsh/src/lib/i18n/catalog.generated.ts',
  ...files('generated/packages/nsh/src/lib/i18n/catalogs')];
const pinned=JSON.parse(fs.readFileSync('logs/resources.json'));
const portable=Object.fromEntries(Object.entries(pinned).map(([file,value])=>[
  file===setting('bundle')?'bundle':file.startsWith(dep+'/')?'deps/'+file.slice(dep.length+1):file,value]));
if(createHash('sha256').update(JSON.stringify(portable,null,2)+'\n').digest('hex')!=='51cc13a7e35ed9c585e1778fc91f3044e4e5702ffa1e81420b666abcd090b4ef')throw Error('Untrusted gallery resources');
function verify(list,manifest){
  for(const f of list)if(hash(f)!==manifest[f])throw Error(`Unverified resource ${f}`);
}
verify(inputs,pinned);
if(hash('work/node_modules/.bun/@babel+parser@7.29.0/node_modules/@babel/parser/lib/index.js')!=='c09a452686d62e1b9b7d68f8e1606144cb2c422586e28fc533f5d1b56a51cbf5')throw Error('Unexpected TSX parser');
execFileSync('sha256sum',['-c','--quiet',path.resolve('logs/web-files.sha256')],{cwd:assets});
const references=['src/reference.tsx','src/gallery.tsx','src/catalog.mjs',...files('src/fixtures').filter(f=>f.endsWith('.tsx')),...files('react'),...files('bundle')];
const dependencies=JSON.parse(fs.readFileSync('bundle/bundle.json')).watchFiles.filter(f=>f.includes('/node_modules/'));
const all=[...references,...dependencies];
if(process.argv[2]==='record'){
  if(process.env.NSH_LAB_SOURCE)throw Error('Cannot record a candidate');
  fs.writeFileSync('logs/reference.json',JSON.stringify(Object.fromEntries(all.map(f=>[f,hash(f)])),null,2));
}else verify(all,JSON.parse(fs.readFileSync('logs/reference.json')));
