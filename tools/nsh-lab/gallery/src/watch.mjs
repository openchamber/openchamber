import {watch,rmSync} from 'node:fs';
import path from 'node:path';
import {build} from './build.mjs';
import {randomUUID} from 'node:crypto';

export function watchGallery(fast){
  const base=process.env.GALLERY_BUNDLE;
  let version=0, good=0, timer, next, stopped=false, dirty=false, basis=base;
  const clients=new Set();
  const pending=new Map();
  let basisID=randomUUID();
  const changed=()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(stopped)return;
      version++;
      const current=version;
      const dir=`${base}-${current}`;
      next=(next??Promise.resolve()).catch(()=>{}).then(async()=>{
        if(fast&&!dirty){
          const result=await fast.compile(dir,basis);
          if(result){item.basis=basisID;return result}
          rmSync(dir,{recursive:true,force:true});
        }
        dirty=false;
        try{
          const result=await build(dir);
          basis=dir;
          item.basis=basisID=randomUUID();
          return result;
        }catch(error){dirty=true;throw error}
      });
      const item={dir,ready:next};
      pending.set(current,item);
      next.then(result=>{
        item.result=result;
        good=current;
        console.log(`Built ${current} in ${Math.round(result.ms)} ms`);
        for(const [id,old] of pending)if(id<current-1&&old.dir!==basis){
          pending.delete(id);
          if(id>0)rmSync(old.dir,{recursive:true,force:true});
        }
      },error=>{
        item.error=error.message;
        console.error(item.error);
        rmSync(dir,{recursive:true,force:true});
        for(const [id,old] of pending)if(id<current-1&&id!==good&&old.dir!==basis){
          pending.delete(id);
          if(id>0)rmSync(old.dir,{recursive:true,force:true});
        }
      });
      for(const client of clients)client.write(`data: ${current}\n\n`);
    },20);
  };
  pending.set(0,{dir:base,basis:basisID,ready:Promise.resolve()});
  const root=path.resolve(process.env.GALLERY_WORK);
  const watches=['packages/nsh/src','packages/ui/src','packages/nsh/theme','packages/sdk/src'].map(d=>watch(path.join(root,d),{recursive:true},(_,name)=>{
    if(!name||!fast?.files.includes(path.join(root,d,name)))dirty=true;
    changed();
  }));
  watches.push(watch(path.join(root,'packages/nsh'),(_,f)=>{
    if(f==='gallery.tsx')fast=null;
    if(!f||['gallery.tsx','nsh.json','tsconfig.json'].includes(f)||f.startsWith('fixture-')){dirty=true;changed()}
  }));
  return {
    get version(){return version},
    get good(){return good},
    at:id=>pending.get(id),
    subscribe(res){
      clients.add(res);
      res.writeHead(200,{'Content-Type':'text/event-stream'});
      res.write(`data: ${pending.get(version)?.error?good:version}\n\n`);
      res.on('close',()=>clients.delete(res));
    },
    async close(){
      stopped=true;
      clearTimeout(timer);
      for(const w of watches)w.close();
      for(const client of clients)client.end();
      await next?.catch(()=>{});
    },
  };
}
