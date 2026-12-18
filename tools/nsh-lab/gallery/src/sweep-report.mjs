import fs from 'node:fs';
import {snapshot} from './identity.mjs';
import {check as validate} from './binding.mjs';
import {collect,totals} from './records.mjs';
const initial=process.argv[2]==='--first';
let dirs=process.argv.slice(initial?3:2);
if(!dirs.length)throw Error('Expected evidence folders');
if(!initial&&dirs.length===1&&fs.existsSync(dirs[0]+'/runtime.json')){
  const previous=JSON.parse(fs.readFileSync(dirs[0]+'/runtime.json')).previous;
  if(!previous.every(p=>/^evidence\/discovery\/pairs-\w+$/.test(p)))throw Error('Bad continuation path');
  dirs=[...previous,...dirs];
}
const source=snapshot(),rows=new Map(),units=new Set(),runs=[];
for(const dir of dirs){
  const key=validate(dir,source);
  if(!key)throw Error('Stale inputs: '+dir);
  const selection=JSON.parse(fs.readFileSync(dir+'/sources.json'));
  const allowed=new Map(selection.map(g=>[g.unit,new Set(g.ids)]));
  allowed.forEach((_,unit)=>units.add(unit));
  const stats=JSON.parse(fs.readFileSync(dir+(initial?'/first-pass.json':'/progress.json')));
  if(stats.key!==key)throw Error('Wrong progress key');
  runs.push({dir,key,elapsed:stats.elapsed,peakMiB:stats.peakMiB,cpu:stats.cpu,phase:stats.phase});
  collect(dir,key,rows,initial?stats.states*2:Infinity);
}
const passed=new Set(),attempted=new Set(),reasons={},examples={},byUnit={};
let complete=0,paired=0,oneTheme=0;
for(const {unit,id,light,dark,proof} of rows.values()){
  if(!light||!dark)continue;
  attempted.add(unit);complete++;
  const g=byUnit[unit]??={tested:0,paired:0,pixels:0,dom:0};
  g.tested++;
  if(proof){paired++;passed.add(unit);g.paired++;g[proof]++;continue}
  if(light.verified||dark.verified)oneTheme++;
  const causes=new Set();
  for(const row of [light,dark])if(!row.verified){
    if(row.reason)causes.add(row.reason);
    else for(const side of ['nsh','react'])if(row[side]?.reason)causes.add(side+': '+row[side].reason);
  }
  for(const reason of causes){
    reasons[reason]=(reasons[reason]??0)+1;
    const list=examples[reason]??=[];
    if(list.length<3)list.push(unit+':'+id);
  }
}
const summary={runs,groups:units.size,attempted:attempted.size,groupsPaired:passed.size,states:complete,paired,oneTheme,
  evidence:totals([...rows.values()]),
  reasons:Object.entries(reasons).sort((a,b)=>b[1]-a[1]).map(([reason,n])=>({reason,n,examples:examples[reason]})),
  unvisited:[...units].filter(u=>!attempted.has(u)),missing:[...attempted].filter(u=>!passed.has(u)),byUnit};
const target=dirs.at(-1)+(initial?'/initial-summary.json':'/summary.json');
const proofFile=target.replace('summary.json','latest.jsonl');
fs.writeFileSync(proofFile+'.tmp',[...rows.values()].map(({unit,id,dir,proof,light,dark})=>JSON.stringify({unit,id,dir,proof,light:light.verified,dark:dark.verified})).join('\n')+'\n');
fs.renameSync(proofFile+'.tmp',proofFile);
fs.writeFileSync(target+'.tmp',JSON.stringify(summary,null,2));fs.renameSync(target+'.tmp',target);
console.log({...summary,runs:runs.map(r=>({...r,key:r.key.slice(0,10)})),byUnit:undefined,unvisited:summary.unvisited.length,missing:summary.missing.slice(0,5),reasons:summary.reasons.slice(0,7).map(r=>[r.reason,r.n])});
