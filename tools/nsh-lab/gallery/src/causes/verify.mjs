import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {routes} from './deps.mjs';
import {sha,requireValue as check} from './input.mjs';
const out=process.env.CAUSE_OUT,plan=JSON.parse(fs.readFileSync(out+'/candidate-input.json'));
const edits=plan.changes.map((change,i)=>{
  const file=path.resolve('work',change.path);
  check(fs.realpathSync(file)===file&&fs.statSync(file).isFile(),'Invalid staged path');
  const base=fs.readFileSync(file),edited=fs.readFileSync(`edit-${i}`);
  check(sha(base)===change.before&&sha(edited)===change.after,'Staged source differs from input');
  return {change,base,edited};
});
const deadline=Date.now()+900000;
async function budget(){
  for(;;){
    const disk=fs.statfsSync('.');
    check(Date.now()<deadline&&disk.bavail*disk.bsize>10*1024**3&&!fs.existsSync(out+'/STOP'),'Budget exhausted');
    if(os.loadavg()[0]<6.8&&os.freemem()>900*1024**2)return;
    await wait(10000);
  }
}
function select(rows,meta){
  const watched=new Set(meta.watchFiles.map(f=>path.relative(path.resolve('work'),f)));
  const frequencies=new Map(),views=[];
  for(const row of rows){
    const differs=!row.reference.errors.length&&!row.candidate.errors.length&&row.reference.sha256!==row.candidate.sha256;
    const graph=differs?routes(row):new Map();
    const likely=row.changes.filter(c=>watched.has(c.path)&&graph.has(c.path));
    for(const c of likely)frequencies.set(c.path,(frequencies.get(c.path)??0)+1);
    views.push({unit:row.unit,id:row.id,theme:row.theme,differs,chains:likely.map(c=>graph.get(c.path))});
    row.selected=likely.map(c=>c.path);
  }
  const ranked=[...frequencies.keys()].sort((a,b)=>frequencies.get(b)-frequencies.get(a));
  const chosen=ranked.slice(0,6);
  fs.writeFileSync(out+'/plan.json',JSON.stringify({chosen,overBudget:ranked.slice(6),views},null,2));
  return chosen.map(p=>'minus'+edits.findIndex(e=>e.change.path===p));
}
export const candidate={edits,cases:plan.cases,budget,select};
