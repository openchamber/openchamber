import fs from 'node:fs';
import {setting} from './machine.mjs';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {performance} from 'node:perf_hooks';
const source=path.resolve(process.env.GALLERY_WORK||'work','packages/nsh');
const root=path.resolve('work');
export async function build(out=process.env.GALLERY_BUNDLE||'bundle',entry='gallery.tsx') {
  const start=performance.now();
  const dir=path.resolve(out);
  await promisify(execFile)(setting('bundle'),[`${source}/${entry}`,`${source}/.nsh/rust-describe/description.json`,dir],{cwd:source,env:{...process.env,RAYON_NUM_THREADS:'4'},timeout:process.env.GALLERY_IMPORT_OUT?100000:20000,maxBuffer:8388608});
  const files=JSON.parse(fs.readFileSync(`${dir}/bundle.json`)).chunks.concat('bundle.js');
  return {ms:performance.now()-start,bytes:files.reduce((total,name)=>total+fs.statSync(path.join(dir,name)).size,0)};
}
if (process.argv[1]===import.meta.filename) {
  console.log('NSH',await build());
  const {build: vite}=await import('../work/node_modules/vite/dist/node/index.js');
  const cfg=(await import('../work/packages/nsh/reference/react/vite.config.mjs')).default;
  if(process.env.GALLERY_IMPORT_OUT){
    const inputs=new Set();
    const capture=()=>({name:'gallery-inputs',generateBundle(){
      for(const f of [...this.getModuleIds(),...this.getWatchFiles().filter(f=>f.includes('/node_modules/'))])if(!f.includes('\0'))inputs.add(f.split('?')[0]);
      fs.writeFileSync('vite-inputs.json',JSON.stringify([...inputs]));
    }});
    cfg.plugins.push(capture());
    cfg.worker={format:'es',plugins:()=>[capture()]};
  }
  await vite({...cfg,configFile:false,cacheDir:path.resolve('vite-cache'),css:{postcss:root},build:{target:'esnext',outDir:path.resolve('react'),emptyOutDir:true,reportCompressedSize:false,chunkSizeWarningLimit:50000}});
}
