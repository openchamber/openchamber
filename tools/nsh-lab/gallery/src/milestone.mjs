import fs from 'node:fs';
const [dir,target]=process.argv.slice(2);
const watcher=fs.watch(dir,(_,name)=>{if(name==='progress.json')check()});
function check(){
  if(!fs.existsSync(dir+'/progress.json'))return;
  const p=JSON.parse(fs.readFileSync(dir+'/progress.json'));
  if(p.states>=Number(target)||['complete','partial'].includes(p.phase)){
    console.log({...p,counts:Object.entries(p.counts).sort((a,b)=>b[1]-a[1]).slice(0,8)});
    watcher.close();
  }
}
check();
